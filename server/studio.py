"""Vocolex Studio: voice-sample QC, presence restore, natural dynamics, key shift and instant remixes.

Everything here is pure numpy/scipy DSP plus ffmpeg for pitch-preserving key changes, so a remix of an
already-converted vocal takes seconds instead of re-running Seed-VC.
"""
from __future__ import annotations

import json
import math
import os
import subprocess
import threading
from pathlib import Path
from typing import Any

import numpy as np
from scipy import ndimage, signal

from . import audio, config, db

SR = audio.SR
_REMIX_LOCK = threading.Lock()

DEFAULT_CLARITY = 55      # % of the presence curve toward the original lead vocal
DEFAULT_NATURAL = 35      # % of the gentle level-levelling compressor
DEFAULT_KEY = 0
KEY_MIN, KEY_MAX = -7, 7

CLARITY_FMIN = 160.0
CLARITY_FMAX = 8500.0
CLARITY_BANDS = 24
CLARITY_MAX_BOOST = 12.0
CLARITY_MAX_CUT = -7.0


class RemixBusy(RuntimeError):
    """Raised when another remix is already rendering."""


def _to_1d(x: np.ndarray) -> np.ndarray:
    arr = np.asarray(x, dtype=np.float32)
    if arr.ndim == 2:
        return arr.mean(axis=1).astype(np.float32)
    return arr


def _db(value: float) -> float:
    return 20.0 * math.log10(max(1e-9, float(value)))


# ---------------------------------------------------------------------------
# voice sample check
# ---------------------------------------------------------------------------

def _active_power_spectrum(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Welch-ish average spectrum over frames that actually carry voice (within 35 dB of the loud end)."""
    mono = _to_1d(x).astype(np.float64)
    nper = 8192 if mono.size >= 16384 else 2048
    if mono.size < nper:
        mono = np.pad(mono, (0, nper - mono.size))
    hop = nper // 4
    n_frames = 1 + (mono.size - nper) // hop
    idx = np.arange(nper)[None, :] + hop * np.arange(n_frames)[:, None]
    frames = mono[idx] * np.hanning(nper)[None, :]
    power = np.abs(np.fft.rfft(frames, axis=1)) ** 2  # (frames, bins)
    energy = power.sum(axis=1)
    if energy.size > 1 and energy.max() > 0:
        keep = energy >= energy.max() * 10 ** (-35.0 / 10.0)
        if int(keep.sum()) >= 3:
            power = power[keep]
    psd = power.mean(axis=0) + 1e-20
    freqs = np.fft.rfftfreq(nper, 1.0 / SR)
    return freqs, psd


def analyze_sample(x: np.ndarray, *, duration: float | None = None, rms_db: float | None = None, clipped: int = 0) -> dict[str, Any]:
    """Check whether a voice sample is clear/balanced enough to clone well, with concrete tips."""
    mono = _to_1d(x).astype(np.float64)
    dur = float(duration if duration is not None else len(mono) / SR)
    rms = _db(np.sqrt(np.mean(mono ** 2) + 1e-12)) if rms_db is None else float(rms_db)
    if len(mono) < SR // 2:
        return {
            "score": 0, "tone": "weak", "label": "Too short", "summary": "The sample is too short to judge — at least 5 seconds is needed.",
            "low_pct": 0.0, "body_pct": 0.0, "presence_pct": 0.0, "air_pct": 0.0, "clarity_pct": 0.0,
            "rolloff_hz": 0.0, "flatness": 0.0, "median_f0_hz": 0.0, "duration": round(dur, 2),
            "tips": ["Record or upload 10–15 seconds of singing or talking."],
        }
    f, psd = _active_power_spectrum(mono)
    total = float(psd.sum())

    def share(lo: float, hi: float) -> float:
        return float(psd[(f >= lo) & (f < hi)].sum() / total)

    low = share(30.0, 250.0)
    body = share(250.0, 1500.0)
    presence = share(1500.0, 5000.0)
    air = share(5000.0, 12000.0)
    clarity = presence + air
    cum = np.cumsum(psd) / total
    rolloff = float(f[min(len(f) - 1, int(np.searchsorted(cum, 0.85)))])
    band = (f >= 150.0) & (f <= 6000.0)
    flatness = float(np.exp(np.mean(np.log(psd[band] + 1e-20))) / (np.mean(psd[band]) + 1e-20))
    # A sample recorded in a quiet room is almost completely flat in time; only voiced energy matters,
    # so the spectral flatness above is the main noise indicator.

    score = 100.0
    if clarity < 0.02:
        score -= 42
    elif clarity < 0.045:
        score -= 32
    elif clarity < 0.075:
        score -= 18
    elif clarity > 0.60:
        score -= 8
    if low > 0.60:
        score -= 16
    elif low > 0.45:
        score -= 8
    if flatness > 0.12:
        score -= 18
    elif flatness > 0.05:
        score -= 8
    if dur < 6.0:
        score -= 18
    if rms < -32.0:
        score -= 10
    if clipped > 40:
        score -= 14
    score = int(round(max(0.0, min(100.0, score))))

    tips: list[str] = []
    if clarity < 0.075:
        tips.append(
            f"Only {clarity * 100:.1f}% of this sample's energy is in the 1.5–12 kHz clarity band (a clear vocal usually has 8–25%). "
            "Sing a line or two at normal volume — not a hum or whisper — about 15–20 cm from the phone, with Voice Memos' "
            "noise reduction switched off."
        )
    if low > 0.45:
        tips.append(
            f"{low * 100:.0f}% of the energy sits below 250 Hz (boom/rumble). Hold the phone a hand's width away and don't cup "
            "or cover its microphones."
        )
    if flatness > 0.05:
        tips.append("There is noticeable background noise or hiss. Try a quieter room, away from fans, air-con and windows.")
    if clipped > 40:
        tips.append("The recording clips in a few places — move the phone a little further back or sing slightly softer.")
    if rms < -32.0:
        tips.append("This recording is very quiet. Move closer to the mic or sing louder so the voice fills the recording.")
    if dur < 6.0:
        tips.append("Shorter than 6 seconds — 10–15 seconds of steady singing gives Seed-VC a much better reference.")

    if score >= 85:
        tone, label = "good", "Studio clear"
        summary = "Clean, balanced sample — a strong reference for singing voice conversion."
    elif score >= 70:
        tone, label = "good", "Clear & balanced"
        summary = "Good sample. Seed-VC will pick up this tone well."
    elif score >= 55:
        tone, label = "ok", "Warm & soft"
        summary = "Usable, with a soft, warm tone. The AI vocal will inherit that softness — Clarity in the Studio can add presence back."
    elif score >= 40:
        tone, label = "weak", "A little muffled"
        summary = "Most of this sample's energy is low-end, so the AI voice will sound thick and a little muffled. A brighter singing sample will be noticeably clearer."
    else:
        tone, label = "weak", "Too muffled"
        summary = "This sample has very little presence above 1.5 kHz, so the converted voice will sound like it's behind a blanket. Re-recording 10–15 s of singing is the single biggest upgrade."

    return {
        "score": score,
        "tone": tone,
        "label": label,
        "summary": summary,
        "low_pct": round(low * 100, 1),
        "body_pct": round(body * 100, 1),
        "presence_pct": round(presence * 100, 1),
        "air_pct": round(air * 100, 1),
        "clarity_pct": round(clarity * 100, 1),
        "rolloff_hz": round(rolloff, 0),
        "flatness": round(flatness, 4),
        "median_f0_hz": round(float(audio.estimate_vocal_median_f0(mono)), 1),
        "duration": round(dur, 2),
        "tips": tips,
    }


# ---------------------------------------------------------------------------
# clarity / presence restore
# ---------------------------------------------------------------------------

def clarity_curve(vocal: np.ndarray, reference: np.ndarray, *, fmin: float = CLARITY_FMIN, fmax: float = CLARITY_FMAX, bands: int = CLARITY_BANDS) -> list[list[float]]:
    """Band gains (dB) that would pull `vocal`'s spectral balance toward the original lead `reference`.

    Only the upper range (160 Hz–8.5 kHz) is matched, in third-octave-ish bands, and the raw gains are
    stored (clipped to ±15 dB); `apply_clarity` decides how much of the curve to apply.
    """
    v = _to_1d(vocal)
    r = _to_1d(reference)
    n = min(len(v), len(r))
    if n < SR:
        return []
    f, pv = _active_power_spectrum(v[:n])
    _, pr = _active_power_spectrum(r[:n])
    centers = np.geomspace(fmin, fmax, bands)
    half = 2 ** (1.0 / 6.0)
    raw = np.zeros(bands, dtype=np.float64)
    for i, c in enumerate(centers):
        sel = (f >= c / half) & (f < c * half)
        if int(sel.sum()) == 0:
            k = int(np.argmin(np.abs(f - c)))
            pv_b, pr_b = pv[k], pr[k]
        else:
            pv_b, pr_b = float(pv[sel].mean()), float(pr[sel].mean())
        raw[i] = float(np.clip(10.0 * np.log10((pr_b + 1e-20) / (pv_b + 1e-20)), -15.0, 15.0))
    smooth = np.convolve(np.pad(raw, (1, 1), mode="edge"), [0.25, 0.5, 0.25], mode="valid")
    curve: list[list[float]] = [[20.0, 0.0], [round(0.6 * fmin, 1), 0.0]]
    curve += [[round(float(c), 1), round(float(g), 2)] for c, g in zip(centers, smooth)]
    curve += [[round(1.12 * fmax, 1), 0.0], [20000.0, 0.0]]
    return curve


def apply_clarity(x: np.ndarray, curve: list[list[float]] | None, amount: float, sr: int = SR) -> np.ndarray:
    """Zero-phase FFT EQ: applies `amount` (0–1) of the stored log-frequency gain curve."""
    arr = np.asarray(x, dtype=np.float32)
    if not curve or amount <= 0.005 or arr.size == 0:
        return arr
    was_1d = arr.ndim == 1
    if was_1d:
        arr = arr[:, None]
    n = len(arr)
    nfft = 1 << int(math.ceil(math.log2(max(2, n + 8192))))
    freqs = np.fft.rfftfreq(nfft, 1.0 / sr)
    pts = np.asarray(curve, dtype=np.float64)
    gain_db = np.interp(np.log(np.maximum(freqs, 1.0)), np.log(pts[:, 0]), pts[:, 1])
    gain_db = np.clip(gain_db * float(amount), CLARITY_MAX_CUT, CLARITY_MAX_BOOST)
    mult = 10.0 ** (gain_db / 20.0)
    out = np.empty((n, arr.shape[1]), dtype=np.float32)
    for ch in range(arr.shape[1]):
        spec = np.fft.rfft(arr[:, ch].astype(np.float64), nfft)
        out[:, ch] = np.fft.irfft(spec * mult, nfft)[:n].astype(np.float32)
    return out[:, 0] if was_1d else out


# ---------------------------------------------------------------------------
# natural dynamics (gentle leveler)
# ---------------------------------------------------------------------------

def compress_natural(x: np.ndarray, amount: float = DEFAULT_NATURAL / 100.0, sr: int = SR) -> np.ndarray:
    """Gentle RMS leveler: evens out loud/quiet phrases without pumping or squashing consonants.

    Uses a 50 ms RMS detector and a ~40 ms smoothed gain curve (both vectorised), so it is fast and
    adds no clicks. Make-up gain restores the original loud energy, so the Voice dB slider keeps its
    meaning. `amount` 0–1 controls ratio (up to ~2.8:1) and threshold.
    """
    arr = np.asarray(x, dtype=np.float32)
    a = float(np.clip(amount, 0.0, 1.0))
    if a <= 0.005 or len(arr) < sr // 4:
        return arr
    was_1d = arr.ndim == 1
    mono = arr if was_1d else arr.mean(axis=1)
    power = np.asarray(mono, dtype=np.float64) ** 2
    win = max(1, int(0.05 * sr))
    env = np.sqrt(np.maximum(ndimage.uniform_filter1d(power, size=win, mode="nearest"), 1e-16))
    env_db = 20.0 * np.log10(env + 1e-9)

    hop = max(1, int(0.02 * sr))
    nf = len(power) // hop
    if nf >= 10:
        frames = np.sqrt(np.mean(power[: nf * hop].reshape(nf, hop), axis=1) + 1e-12)
        fdb = 20.0 * np.log10(frames + 1e-9)
        active = fdb > (float(np.percentile(fdb, 95)) - 30.0)
        ref_db = _db(np.sqrt(np.mean(frames[active] ** 2))) if active.any() else _db(np.sqrt(np.mean(power)))
    else:
        ref_db = _db(np.sqrt(np.mean(power)))

    ratio = 1.0 + 1.8 * a
    threshold = ref_db - 3.0
    over = np.maximum(0.0, env_db - threshold)
    gain_db = -(1.0 - 1.0 / ratio) * over
    gain_db = ndimage.uniform_filter1d(gain_db, size=max(1, int(0.04 * sr)), mode="nearest")
    g = 10.0 ** (gain_db / 20.0)
    makeup = float(np.sqrt(np.mean(env ** 2)) / max(1e-9, np.sqrt(np.mean((env * g) ** 2))))
    g = (g * makeup).astype(np.float32)
    out = (arr * (g if was_1d else g[:, None])).astype(np.float32)
    peak = float(np.max(np.abs(out))) if out.size else 0.0
    if peak > 0.97:
        out = (out * (0.97 / peak)).astype(np.float32)
    return out


# ---------------------------------------------------------------------------
# key shift (whole song, tempo preserved)
# ---------------------------------------------------------------------------

def pitch_shift(x: np.ndarray, semitones: float, sr: int = SR) -> np.ndarray:
    """Pitch-shift while preserving duration: asetrate lowers pitch+speed, atempo restores the speed."""
    arr = np.asarray(x, dtype=np.float32)
    if abs(float(semitones)) < 0.01:
        return arr
    if not (-12.0 <= float(semitones) <= 12.0):
        raise ValueError("Key shift is limited to ±12 semitones.")
    was_1d = arr.ndim == 1
    if was_1d:
        arr = arr[:, None]
    n, ch = len(arr), arr.shape[1]
    factor = 2.0 ** (float(semitones) / 12.0)
    af = f"asetrate={sr * factor:.4f},aresample={sr},atempo={1.0 / factor:.6f}"
    cmd = [
        config.FFMPEG, "-v", "error", "-nostdin", "-f", "f32le", "-ar", str(sr), "-ac", str(ch), "-i", "pipe:0",
        "-af", af, "-f", "f32le", "-ac", str(ch), "-ar", str(sr), "pipe:1",
    ]
    res = subprocess.run(cmd, input=np.ascontiguousarray(arr).tobytes(), capture_output=True, timeout=300)
    if res.returncode != 0:
        lines = res.stderr.decode(errors="replace").strip().splitlines()
        raise audio.AudioError(f"Key shift failed: {lines[-1] if lines else 'ffmpeg error'}")
    out = np.frombuffer(res.stdout, dtype="<f4")
    if out.size == 0:
        raise audio.AudioError("Key shift failed: ffmpeg returned no audio.")
    out = out[: (out.size // ch) * ch].reshape(-1, ch).astype(np.float32, copy=True)
    if len(out) < n:
        out = np.pad(out, ((0, n - len(out)), (0, 0)))
    else:
        out = out[:n]
    return out[:, 0] if was_1d else out


# ---------------------------------------------------------------------------
# preview window + rendering
# ---------------------------------------------------------------------------

def pick_preview_window(reference_mono: np.ndarray, seconds: float = 25.0, sr: int = SR) -> float:
    """Start time (s) of the loudest `seconds`-long vocal window — usually a chorus."""
    mono = _to_1d(reference_mono).astype(np.float64)
    n = len(mono)
    want = int(seconds * sr)
    if n <= want:
        return 0.0
    hop_s = 0.5
    hop = int(hop_s * sr)
    nf = n // hop
    k = max(1, int(round(seconds / hop_s)))
    if nf <= k:
        return 0.0
    energy = np.mean(mono[: nf * hop].reshape(nf, hop) ** 2, axis=1)
    cum = np.concatenate([[0.0], np.cumsum(energy)])
    sums = cum[k:] - cum[:-k]
    idx = int(np.argmax(sums))
    start = max(0.0, idx * hop_s - 0.25)
    start = min(start, (n - want) / sr)
    return round(float(start), 2)


def render_stems(
    base_vocal: np.ndarray,
    instrumental: np.ndarray,
    *,
    duration: float,
    vocal_gain_db: float = 0.0,
    inst_gain_db: float = 0.0,
    key_semitones: int = 0,
    clarity: int = DEFAULT_CLARITY,
    natural: int = DEFAULT_NATURAL,
    curve: list[list[float]] | None = None,
    preview_start: float = 0.0,
    preview_seconds: float | None = None,
    sr: int = SR,
) -> dict[str, Any]:
    """Apply the studio chain and mix. Returns {'mix', 'vocal', 'duration', 'stats'}."""
    base = _to_1d(base_vocal).astype(np.float32)
    inst = audio.to_stereo(instrumental).astype(np.float32)
    if preview_seconds:
        a = max(0, int(round(float(preview_start) * sr)))
        b = a + int(round(float(preview_seconds) * sr))
        base = base[a:b]
        inst = inst[a:b]
        render_dur = float(preview_seconds)
    else:
        render_dur = float(duration)

    vocal = audio.highpass(base, sr, 85.0) if len(base) > 64 else base
    if clarity and curve:
        vocal = apply_clarity(vocal, curve, float(clarity) / 100.0, sr)
    if natural:
        vocal = compress_natural(vocal, float(natural) / 100.0, sr)
    key = int(round(float(key_semitones or 0)))
    if key:
        vocal = pitch_shift(vocal, key, sr)
        inst = pitch_shift(inst, key, sr)

    mixed = audio.mix_audio(
        inst, vocal, vocal_gain_db=float(vocal_gain_db), inst_gain_db=float(inst_gain_db), offset_ms=0.0,
        polish=True, target_duration=render_dur, sr=sr,
    )
    layer = audio.to_stereo(vocal) * np.float32(10.0 ** (float(vocal_gain_db) / 20.0))
    if len(layer) < len(mixed):
        layer = np.vstack([layer, np.zeros((len(mixed) - len(layer), 2), dtype=np.float32)])
    layer = audio.fade_edges(layer[: len(mixed)], sr, 8.0)
    if float(np.max(np.abs(layer))) > 0.97:
        layer = audio.peak_normalize(layer, 0.95)
    peak = float(np.max(np.abs(mixed))) if mixed.size else 0.0
    stats = {
        "mix_rms_db": round(_db(np.sqrt(np.mean(mixed.astype(np.float64) ** 2))), 2) if mixed.size else -99.0,
        "vocal_rms_db": round(_db(np.sqrt(np.mean(layer.astype(np.float64) ** 2))), 2) if layer.size else -99.0,
        "peak_db": round(_db(peak), 2),
    }
    return {"mix": mixed.astype(np.float32), "vocal": layer.astype(np.float32), "duration": round(len(mixed) / sr, 2), "stats": stats}


# ---------------------------------------------------------------------------
# persisted remix workstation
# ---------------------------------------------------------------------------

_REMIX_KEYS = ("vocal_gain_db", "inst_gain_db", "key_semitones", "clarity", "natural")


def _settings(m: dict[str, Any]) -> dict[str, Any]:
    raw = m.get("settings_json")
    if not raw:
        return {}
    if isinstance(raw, dict):
        return dict(raw)
    try:
        parsed = json.loads(raw)
    except Exception:
        return {}
    # Guard against double-encoded JSON (JSON string inside a JSON string).
    if isinstance(parsed, str):
        try:
            inner = json.loads(parsed)
            if isinstance(inner, dict):
                return inner
        except Exception:
            pass
        return {}
    return parsed if isinstance(parsed, dict) else {}


def effective_params(m: dict[str, Any]) -> dict[str, Any]:
    s = _settings(m)
    return {
        "vocal_gain_db": float(m.get("vocal_gain_db") or 0.0),
        "inst_gain_db": float(m.get("inst_gain_db") or 0.0),
        "key_semitones": int(s["key_semitones"]) if s.get("key_semitones") is not None else DEFAULT_KEY,
        "clarity": int(s["clarity"]) if s.get("clarity") is not None else DEFAULT_CLARITY,
        "natural": int(s["natural"]) if s.get("natural") is not None else DEFAULT_NATURAL,
    }


def _render_and_store(m: dict[str, Any], params: dict[str, Any], *, settings: dict[str, Any] | None = None, curve: list[list[float]] | None = None) -> dict[str, Any]:
    """Render a mix row from its saved vocal stem + the track's instrumental, then overwrite its files."""
    stem = m.get("stem_vocal_path")
    if not stem or not Path(stem).exists():
        raise ValueError("This mix doesn't have a saved vocal stem to remix.")
    track = db.get_track(m["track_id"]) if m.get("track_id") else None
    if not track or not track.get("instrumental_path") or not Path(track["instrumental_path"]).exists():
        raise ValueError("The instrumental stem for this mix is no longer available (was the song deleted?).")
    s = dict(settings) if settings is not None else _settings(m)
    preview = s.get("preview") or None
    preview_seconds = float(preview["seconds"]) if preview and preview.get("seconds") else None
    preview_start = float(preview.get("start_s") or 0.0) if preview_seconds else 0.0
    base = audio.to_mono(audio.decode_audio(stem, mono=True))
    inst = audio.decode_audio(track["instrumental_path"])
    dur = preview_seconds if preview_seconds else float(track.get("duration") or len(inst) / SR)
    if curve is None:
        curve = s.get("clarity_curve") or []
    if params["clarity"] and not curve:
        ref_path = track.get("vocals_path")
        if ref_path and Path(ref_path).exists():
            ref = audio.to_mono(audio.decode_audio(ref_path))
            if preview_seconds:
                a = max(0, int(preview_start * SR))
                ref = ref[a: a + int(preview_seconds * SR)]
            curve = clarity_curve(base, ref)
    res = render_stems(
        base, inst, duration=dur,
        vocal_gain_db=params["vocal_gain_db"], inst_gain_db=params["inst_gain_db"], key_semitones=params["key_semitones"],
        clarity=params["clarity"], natural=params["natural"], curve=curve,
        preview_start=preview_start, preview_seconds=preview_seconds,
    )
    out_wav = Path(m["path"])
    out_mp3 = out_wav.with_suffix(".mp3")
    out_vocal = Path(m["vocal_path"]) if m.get("vocal_path") else config.MIXES_DIR / f"{out_wav.stem}_vocal.mp3"
    tag = db.new_id("render_")
    tmp_wav = config.TMP_DIR / f"{tag}.wav"
    tmp_mp3 = config.TMP_DIR / f"{tag}.mp3"
    tmp_vocal = config.TMP_DIR / f"{tag}_vocal.mp3"
    try:
        audio.save_mp3_and_wav(res["mix"], tmp_wav, tmp_mp3)
        audio.encode_audio(res["vocal"], tmp_vocal, fmt="mp3")
        os.replace(tmp_wav, out_wav)
        os.replace(tmp_mp3, out_mp3)
        os.replace(tmp_vocal, out_vocal)
    finally:
        for p in (tmp_wav, tmp_mp3, tmp_vocal):
            p.unlink(missing_ok=True)
    s.update({k: params[k] for k in _REMIX_KEYS})
    s["clarity_curve"] = curve
    s["remixed_at"] = db.now_iso()
    s["remix_count"] = int(s.get("remix_count") or 0) + 1
    s["render_stats"] = res["stats"]
    updated = db.update_mix_render(
        m["id"], wave=audio.waveform(res["mix"]), vocal_wave=audio.waveform(res["vocal"]),
        vocal_gain_db=params["vocal_gain_db"], inst_gain_db=params["inst_gain_db"], duration=res["duration"], settings=s,
    )
    if not updated:
        raise ValueError("Mix not found.")
    return updated


def rebuild_mix(mix_id: str, overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    """Instant remix: apply gain / key / clarity / natural changes to an AI voice mix and re-render."""
    if not _REMIX_LOCK.acquire(blocking=False):
        raise RemixBusy("A remix is already rendering — give it a few seconds.")
    try:
        m = db.get_mix(mix_id)
        if not m:
            raise ValueError("Mix not found.")
        if m.get("kind") != "ai_voice":
            raise ValueError("Remix controls are available for My Voice mixes.")
        params = effective_params(m)
        if overrides:
            for k in _REMIX_KEYS:
                if overrides.get(k) is not None:
                    params[k] = overrides[k]
        params["vocal_gain_db"] = float(np.clip(float(params["vocal_gain_db"]), -18.0, 18.0))
        params["inst_gain_db"] = float(np.clip(float(params["inst_gain_db"]), -18.0, 12.0))
        params["key_semitones"] = int(np.clip(int(round(float(params["key_semitones"]))), KEY_MIN, KEY_MAX))
        params["clarity"] = int(np.clip(int(round(float(params["clarity"]))), 0, 100))
        params["natural"] = int(np.clip(int(round(float(params["natural"]))), 0, 100))
        return _render_and_store(m, params)
    finally:
        _REMIX_LOCK.release()


# ---------------------------------------------------------------------------
# startup backfills / upgrades
# ---------------------------------------------------------------------------

def backfill_voices() -> None:
    """Add a sample check to voice profiles created before analysis existed."""
    for v in db.list_voices():
        if v.get("analysis_json"):
            continue
        try:
            sp = Path(v["sample_path"])
            if not sp.exists():
                continue
            x = audio.to_mono(audio.decode_audio(sp, mono=True))
            analysis = analyze_sample(x, duration=float(v.get("duration") or len(x) / SR))
            db.update_voice_analysis(v["id"], analysis)
        except Exception as exc:  # noqa: BLE001
            print(f"[studio] voice analysis backfill failed for {v['id']}: {exc}", flush=True)


def upgrade_legacy_mixes() -> None:
    """Give AI mixes made before the remix studio a saved vocal stem + clarity curve, then re-render them."""
    if not _REMIX_LOCK.acquire(blocking=False):
        return
    try:
        for m in db.list_mixes():
            if m.get("kind") != "ai_voice" or m.get("stem_vocal_path"):
                continue
            try:
                _upgrade_legacy_mix(m)
            except Exception as exc:  # noqa: BLE001
                print(f"[studio] could not add remix stems to {m['id']}: {exc}", flush=True)
    finally:
        _REMIX_LOCK.release()


def _upgrade_legacy_mix(m: dict[str, Any]) -> None:
    track = db.get_track(m["track_id"]) if m.get("track_id") else None
    if not track or not track.get("vocals_path") or not track.get("instrumental_path"):
        raise RuntimeError("track or stems missing")
    raw_path = None
    for j in db.list_jobs(80):
        if j.get("type") == "ai_voice" and j.get("mix_id") == m["id"]:
            cand = config.TRACKS_DIR / m["track_id"] / "ai" / f"vocal_{j['id']}.wav"
            if cand.exists():
                raw_path = cand
                break
    if raw_path is None:
        raise RuntimeError("converted vocal stem not found")
    s = _settings(m)
    ref = audio.to_mono(audio.decode_audio(track["vocals_path"]))
    preview = s.get("preview") or None
    if preview and preview.get("seconds"):
        a = max(0, int(float(preview.get("start_s") or 0.0) * SR))
        ref = ref[a: a + int(float(preview["seconds"]) * SR)]
    raw = audio.to_mono(audio.decode_audio(raw_path, mono=True))
    n = min(len(raw), len(ref))
    raw, ref = raw[:n], ref[:n]
    if s.get("level_match_db") is None:
        from . import voice as _voice  # local import: voice.py imports studio at module load

        base, gain_db = _voice.match_vocal_level(raw, ref)
    else:
        gain_db = float(s["level_match_db"])
        base = (raw * np.float32(10.0 ** (gain_db / 20.0))).astype(np.float32)
    curve = clarity_curve(base, ref)
    stem_id = Path(m["path"]).stem
    base_path = config.MIXES_DIR / f"{stem_id}_vocal.wav"
    audio.encode_audio(base, base_path, fmt="wav")
    s["clarity_curve"] = curve
    s["level_match_db"] = round(float(gain_db), 2)
    if s.get("clarity") is None:
        s["clarity"] = DEFAULT_CLARITY
    if s.get("natural") is None:
        s["natural"] = DEFAULT_NATURAL
    if s.get("key_semitones") is None:
        s["key_semitones"] = DEFAULT_KEY
    fresh = db.update_mix_stem(m["id"], str(base_path), s)
    if fresh:
        # Render the upgraded audio (adds clarity + natural leveling). Best-effort: never break startup.
        try:
            _render_and_store(m, effective_params(fresh), settings=s, curve=curve)
        except Exception as exc:  # noqa: BLE001
            print(f"[studio] legacy mix {m['id']} stem saved, first render skipped: {exc}", flush=True)
