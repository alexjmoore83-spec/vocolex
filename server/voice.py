"""Voice Lab: sample preparation, Seed-VC singing voice conversion, and Lite timbre fallback."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from scipy import signal

from . import audio, config, db, separation, studio

_PROGRESS_RE = re.compile(r"^PROGRESS:(\d+):(.*)$")
_ERROR_RE = re.compile(r"^ERROR:(.*)$")


# ---------------------------------------------------------------------------
# voice sample preparation
# ---------------------------------------------------------------------------

def prepare_voice_sample(raw_bytes: bytes) -> tuple[np.ndarray, float, list[float], str | None]:
    """Decode, clean and shorten a voice sample. Returns (mono samples, duration, waveform, note)."""
    x = audio.decode_audio(raw_bytes, mono=True)
    if len(x) < int(0.4 * audio.SR):
        raise audio.AudioError("That sample is too short — record or upload at least 5 seconds.")
    x = audio.trim_silence(x, audio.SR, threshold_db=-45.0, pad=0.08)
    note = None
    duration = len(x) / audio.SR
    if duration < 5.0:
        note = "Short sample — 8–15 seconds usually gives a closer match."
    if duration > 20.0:
        x = x[: 20 * audio.SR]
        duration = len(x) / audio.SR
        note = "We kept the first 20 seconds, which is plenty for a voice profile."
    x = audio.highpass(x, audio.SR, 70.0)
    rms = float(np.sqrt(np.mean(x.astype(np.float64) ** 2))) + 1e-9
    x = x * (0.12 / rms)
    x = audio.peak_normalize(x, 0.92)
    return x.astype(np.float32), round(duration, 2), audio.waveform(x), note


def voice_engine_info() -> dict[str, Any]:
    installed = config.VOICE_PY.exists() and (config.VOICE_ENGINE_DIR / "run_seedvc.py").exists()
    return {
        "seedvc_installed": installed,
        "name": "Seed-VC singing voice conversion" if installed else "Lite timbre match",
        "engine": "seed-vc" if installed else "timbre-lite",
        "note": "Zero-shot singing voice cloning on-device (first run loads the model)." if installed else "Seed-VC is not installed — using the lightweight timbre-match fallback.",
    }


# ---------------------------------------------------------------------------
# Seed-VC subprocess
# ---------------------------------------------------------------------------

def _run_seedvc(source_vocal: Path, ref_sample: Path, out_wav: Path, *, steps: int, cfg_rate: float, progress) -> dict[str, Any]:
    runner = config.VOICE_ENGINE_DIR / "run_seedvc.py"
    if not config.VOICE_PY.exists() or not runner.exists():
        raise RuntimeError("Seed-VC environment is not installed.")
    cmd = [
        str(config.VOICE_PY), str(runner),
        "--source", str(source_vocal),
        "--target", str(ref_sample),
        "--output", str(out_wav),
        "--steps", str(max(6, min(50, int(steps)))),
        "--cfg", f"{max(0.1, min(1.0, float(cfg_rate))):.3f}",
        "--fp16", "1",
    ]
    env = dict(os.environ)
    env["HF_HOME"] = str(config.VOICE_HF_HOME)
    env["HF_HUB_CACHE"] = str(config.VOICE_HF_HOME / "hub")
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["TOKENIZERS_PARALLELISM"] = "false"
    env.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    if os.environ.get("VOCOLEX_VOICE_DEVICE"):
        env["SEEDVC_DEVICE"] = os.environ["VOCOLEX_VOICE_DEVICE"]

    started = time.time()
    last_error = ""
    last_progress = 0.0
    proc = subprocess.Popen(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
        text=True, bufsize=1, cwd=str(config.VOICE_ENGINE_DIR), env=env, encoding="utf-8", errors="replace",
    )
    assert proc.stdout is not None
    try:
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            m = _PROGRESS_RE.match(line)
            if m:
                rp = float(m.group(1))
                stage = m.group(2).strip()
                progress(30 + rp * 0.58, stage)
                last_progress = time.time()
                continue
            e = _ERROR_RE.match(line)
            if e:
                last_error = e.group(1).strip()
                continue
            if line.startswith("ERROR:"):
                last_error = line[6:].strip()
            # keep the tail of ordinary log lines in case of an unexpected crash
            if any(key in line.lower() for key in ("traceback", "error", "exception", "killed")):
                last_error = last_error or line[-300:]
            if time.time() - last_progress > 20 and proc.poll() is None:
                # model loading / vocoder stages don't always emit progress — keep the bar moving a little
                pass
        code = proc.wait(timeout=30)
    except Exception:
        proc.kill()
        raise
    if code != 0 or not out_wav.exists():
        raise RuntimeError(last_error or f"Seed-VC exited with code {code}")
    return {"engine": "seed-vc", "elapsed": round(time.time() - started, 1)}


# ---------------------------------------------------------------------------
# lightweight fallback: match the EQ / timbre envelope of the sample
# ---------------------------------------------------------------------------

def timbre_match(vocal: np.ndarray, reference: np.ndarray, intensity: float = 0.85) -> np.ndarray:
    src = audio.to_mono(vocal).astype(np.float64)
    ref = audio.to_mono(reference).astype(np.float64)
    sr = audio.SR
    if src.size < 2048 or ref.size < 2048:
        return audio.peak_normalize(vocal, 0.93)
    n_fft, hop = 4096, 1024
    _, _, Zs = signal.stft(src, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    _, _, Zr = signal.stft(ref, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    ltas_s = np.mean(np.abs(Zs), axis=1) + 1e-9
    ltas_r = np.mean(np.abs(Zr), axis=1) + 1e-9
    freqs = np.linspace(0, sr / 2, len(ltas_s))
    # smooth spectra in log-frequency-ish bands
    def smooth(v: np.ndarray) -> np.ndarray:
        k = 45
        return np.convolve(np.pad(v, (k // 2, k // 2), mode="edge"), np.ones(k) / k, mode="valid")
    ls, lr = smooth(ltas_s), smooth(ltas_r)
    db_gain = 20 * np.log10((lr / (np.mean(lr) + 1e-9)) / (ls / (np.mean(ls) + 1e-9) + 1e-9) + 1e-9)
    db_gain = np.clip(db_gain, -9.0, 9.0)
    # leave the lowest octave alone (formant matching above ~100 Hz)
    fade = np.clip((freqs - 80.0) / 140.0, 0.0, 1.0)
    db_gain = db_gain * fade * float(np.clip(intensity, 0.2, 1.0)) * 0.9
    gain = 10 ** (db_gain / 20.0)
    _, out = signal.istft(Zs * gain[:, None], fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    out = out[: len(src)]
    if out.size < len(src):
        out = np.pad(out, (0, len(src) - out.size))
    return audio.peak_normalize(out.astype(np.float32), 0.93)


# ---------------------------------------------------------------------------
# vocal level matching
# ---------------------------------------------------------------------------

def _frame_db(x: np.ndarray, win: float = 0.05, sr: int = audio.SR) -> np.ndarray:
    hop = max(1, int(sr * win))
    n = len(x) // hop
    if n == 0:
        return np.zeros(0, dtype=np.float64)
    frames = np.asarray(x[: n * hop], dtype=np.float64).reshape(n, hop)
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    return 20.0 * np.log10(rms + 1e-9)


def match_vocal_level(conv: np.ndarray, reference: np.ndarray, *, max_gain: float = 12.0) -> tuple[np.ndarray, float]:
    """Bring a converted vocal back to the original singer's level; returns (samples, gain dB).

    Seed-VC and timbre_match both return peak-normalised audio, while a real vocal stem sits much
    lower in the mix than the full song. Mixing them raw made the AI vocal 8-12 dB louder than the
    singer it replaces and buried the instrumental. Compare loudness only on frames where both
    vocals are singing, so silence in either render doesn't skew the match.
    """
    conv_f = audio.to_mono(conv).astype(np.float32)
    ref_f = audio.to_mono(reference)
    n = min(len(conv_f), len(ref_f))
    if n < audio.SR:
        return conv_f, 0.0
    conv_db = _frame_db(conv_f[:n])
    ref_db = _frame_db(ref_f[:n])
    m = min(len(conv_db), len(ref_db))
    if m == 0:
        return conv_f, 0.0
    conv_db, ref_db = conv_db[:m], ref_db[:m]
    active = (ref_db > ref_db.max() - 35.0) & (conv_db > conv_db.max() - 35.0)
    if int(active.sum()) < 4:
        active = np.ones(m, dtype=bool)
    conv_rms = float(np.sqrt(np.mean(np.square(10 ** (conv_db[active] / 20.0)))))
    ref_rms = float(np.sqrt(np.mean(np.square(10 ** (ref_db[active] / 20.0)))))
    if conv_rms < 1e-6 or ref_rms < 1e-6:
        return conv_f, 0.0
    gain = float(np.clip(ref_rms / conv_rms, 10 ** (-24 / 20.0), max_gain))
    out = conv_f * gain
    peak = float(np.max(np.abs(out))) if out.size else 0.0
    if peak > 0.97:
        # keep the saved vocal stem below clipping; the final mix has its own limiter
        gain *= 0.97 / peak
        out = conv_f * gain
    return out.astype(np.float32), round(20.0 * np.log10(max(gain, 1e-9)), 2)


# ---------------------------------------------------------------------------
# end-to-end AI voice job
# ---------------------------------------------------------------------------

def run_voice_job(job_id: str, track_id: str, voice_id: str, params: dict[str, Any]) -> dict[str, Any]:
    def setp(pct: float, stage: str, **extra: Any) -> None:
        fields: dict[str, Any] = {"status": "running", "progress": round(float(max(0, min(100, pct))), 1), "stage": stage}
        fields.update(extra)
        db.update_job(job_id, **fields)

    track = db.get_track(track_id)
    voice = db.get_voice(voice_id)
    if not track or not voice:
        raise RuntimeError("The track or voice profile no longer exists.")

    tdir = config.track_dir(track_id)
    work = tdir / "ai"
    work.mkdir(parents=True, exist_ok=True)
    steps = int(params.get("steps") or 20)
    cfg_rate = float(params.get("cfg") or 0.7)
    vocal_gain_db = float(params.get("vocal_gain_db", 0.0))
    inst_gain_db = float(params.get("inst_gain_db", 0.0))
    title = (params.get("title") or "").strip() or f"{track['title']} · My Voice"

    setp(2, "Preparing your voice session…")
    # 1) stems are required for voice conversion
    inst_path = Path(track["instrumental_path"]) if track.get("instrumental_path") else None
    voc_path = Path(track["vocals_path"]) if track.get("vocals_path") else None
    if not inst_path or not voc_path or not inst_path.exists() or not voc_path.exists():
        def sep_progress(p: float, s: str) -> None:
            setp(3 + p * 0.25, f"First, isolating the vocal — {s}")
        setp(3, "Separating the original vocal first…")
        separation.separate_track(track_id, engine=params.get("separation_engine") or "demucs", progress=sep_progress)
        track = db.get_track(track_id) or track
        inst_path = Path(track["instrumental_path"])
        voc_path = Path(track["vocals_path"])

    # 2) run voice conversion
    converted_wav = work / f"vocal_{job_id}.wav"
    engine = "seed-vc"
    fallback_reason = ""
    engine_info = voice_engine_info()
    if engine_info["seedvc_installed"]:
        try:
            _run_seedvc(voc_path, Path(voice["sample_path"]), converted_wav, steps=steps, cfg_rate=cfg_rate, progress=setp)
        except Exception as exc:  # noqa: BLE001
            fallback_reason = str(exc)[:400]
            print(f"[voice] Seed-VC failed for job {job_id}: {fallback_reason}", file=sys.stderr, flush=True)
            engine = "timbre-lite"
    else:
        engine = "timbre-lite"

    setp(89, "Mixing your voice with the instrumental…")
    if engine == "seed-vc":
        conv = audio.to_mono(audio.decode_audio(converted_wav, mono=True))
    else:
        source = audio.to_mono(audio.decode_audio(voc_path))
        ref = audio.to_mono(audio.decode_audio(voice["sample_path"]))
        setp(78, "Shaping the vocal tone to match your sample…")
        conv = timbre_match(source, ref, intensity=max(0.4, cfg_rate))

    # The converted vocal is peak-normalised; put it back at the original singer's level so
    # "0 dB vocal" means "as loud as the singer you replaced" and the band stays audible.
    ref_vocal = audio.to_mono(audio.decode_audio(voc_path))
    conv, level_match_db = match_vocal_level(conv, ref_vocal)
    setp(92, "Balancing your voice with the band…")

    # 3) mix + save
    inst = audio.decode_audio(inst_path)
    duration = float(track.get("duration") or audio.probe_duration(track["file_path"]))
    
    # Build a clarity curve from the original vocal so we can restore presence later.
    clarity_curve: list[list[float]] = []
    try:
        clarity_curve = studio.clarity_curve(conv, ref_vocal)
    except Exception:  # noqa: BLE001
        pass
    
    mix = audio.mix_audio(
        inst, conv, vocal_gain_db=vocal_gain_db, inst_gain_db=inst_gain_db, offset_ms=0.0,
        polish=True, target_duration=duration,
    )
    mix_id = db.new_id("mix_")
    wav_path = config.MIXES_DIR / f"{mix_id}.wav"
    mp3_path = config.MIXES_DIR / f"{mix_id}.mp3"
    stem_mp3 = config.MIXES_DIR / f"{mix_id}_vocal.mp3"
    stem_wav = config.MIXES_DIR / f"{mix_id}_vocal_stem.wav"
    setp(95, "Saving your finished song…")
    audio.save_mp3_and_wav(mix, wav_path, mp3_path)
    audio.encode_audio(audio.to_stereo(conv)[: len(mix)], stem_mp3, fmt="mp3")
    # Save the converted vocal stem (level-matched) for instant remix without re-running Seed-VC.
    audio.encode_audio(conv, stem_wav, fmt="wav")

    created = db.create_mix(
        track_id=track_id,
        track_title=track["title"],
        artist=track.get("artist"),
        title=title,
        kind="ai_voice",
        path=str(wav_path),
        vocal_path=str(stem_mp3),
        duration=round(len(mix) / audio.SR, 2),
        wave=audio.waveform(mix),
        vocal_wave=audio.waveform(conv),
        vocal_gain_db=vocal_gain_db,
        inst_gain_db=inst_gain_db,
        offset_ms=0.0,
        voice_id=voice_id,
        voice_name=voice["name"],
        engine=engine,
        settings={
            "steps": steps, "cfg": cfg_rate, "vocal_gain_db": vocal_gain_db, "inst_gain_db": inst_gain_db,
            "level_match_db": level_match_db, "clarity_curve": clarity_curve,
            "clarity": studio.DEFAULT_CLARITY, "natural": studio.DEFAULT_NATURAL, "key_semitones": 0,
            "fallback_reason": fallback_reason or None, "fallback": engine != "seed-vc",
        },
    )
    # Update the mix with its saved vocal stem path so remix works instantly.
    _settings_dict = created.get("settings_json") or {}
    if isinstance(_settings_dict, str):
        try:
            _settings_dict = json.loads(_settings_dict) or {}
        except Exception:
            _settings_dict = {}
    db.update_mix_stem(created["id"], str(stem_wav), _settings_dict)
    final_stage = "Your version is ready ✨" if engine == "seed-vc" else "Ready with Lite timbre match (Seed-VC was unavailable)"
    setp(100, final_stage, status="done", mix_id=created["id"], result={"mix_id": created["id"], "engine": engine})
    return created


def cleanup_job_files() -> None:
    """Remove temporary job files older than a day (converted vocals are kept as mixes)."""
    cutoff = time.time() - 86400
    for root in (config.TMP_DIR,):
        for p in root.glob("*"):
            try:
                if p.stat().st_mtime < cutoff:
                    if p.is_dir():
                        shutil.rmtree(p, ignore_errors=True)
                    else:
                        p.unlink(missing_ok=True)
            except OSError:
                pass
