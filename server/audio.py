"""Audio helpers: decoding, mixing, alignment and waveforms, all backed by ffmpeg + numpy."""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
from scipy import signal

from . import config

SR = 44100


class AudioError(RuntimeError):
    pass


# ---------------------------------------------------------------------------
# probing / transcoding
# ---------------------------------------------------------------------------

def probe_duration(path: Path | str) -> float:
    cmd = [
        config.FFPROBE, "-v", "error", "-show_entries", "format=duration",
        "-of", "json", str(path),
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        data = json.loads(res.stdout or "{}")
        return float(data.get("format", {}).get("duration") or 0.0)
    except Exception:
        return 0.0


def decode_audio(source: Path | str | bytes, *, sr: int = SR, mono: bool = False) -> np.ndarray:
    """Decode any ffmpeg-readable source to float32 samples shaped (n, channels)."""
    channels = 1 if mono else 2
    cmd = [
        config.FFMPEG, "-v", "error", "-nostdin",
    ]
    input_bytes: bytes | None = None
    if isinstance(source, (bytes, bytearray)):
        cmd += ["-i", "pipe:0"]
        input_bytes = bytes(source)
    else:
        cmd += ["-i", str(source)]
    cmd += ["-f", "f32le", "-acodec", "pcm_f32le", "-ac", str(channels), "-ar", str(sr), "pipe:1"]
    try:
        res = subprocess.run(cmd, input=input_bytes, capture_output=True, timeout=240)
    except subprocess.TimeoutExpired as exc:
        raise AudioError("Audio decoding timed out.") from exc
    if res.returncode != 0:
        msg = res.stderr.decode(errors="replace").strip().splitlines()
        raise AudioError(f"Could not decode audio: {msg[-1] if msg else 'unknown ffmpeg error'}")
    raw = np.frombuffer(res.stdout, dtype="<f4")
    if raw.size == 0:
        raise AudioError("The audio file appears to be empty.")
    arr = raw.reshape(-1, channels).astype(np.float32, copy=True)
    arr[~np.isfinite(arr)] = 0.0
    return arr


def encode_audio(samples: np.ndarray, dst: Path | str, *, sr: int = SR, fmt: str | None = None) -> None:
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    arr = np.asarray(samples, dtype=np.float32)
    if arr.ndim == 1:
        arr = arr[:, None]
    channels = arr.shape[1]
    fmt = (fmt or dst.suffix.lstrip(".")).lower()
    cmd = [
        config.FFMPEG, "-v", "error", "-nostdin", "-y",
        "-f", "f32le", "-ar", str(sr), "-ac", str(channels), "-i", "pipe:0",
    ]
    if fmt == "wav":
        cmd += ["-c:a", "pcm_s16le"]
    elif fmt == "mp3":
        cmd += ["-c:a", "libmp3lame", "-b:a", "192k", "-id3v2_version", "3"]
    elif fmt in ("m4a", "aac"):
        cmd += ["-c:a", "aac", "-b:a", "192k"]
    else:
        raise AudioError(f"Unsupported output format: {fmt}")
    cmd += [str(dst)]
    res = subprocess.run(cmd, input=np.ascontiguousarray(arr).tobytes(), capture_output=True, timeout=300)
    if res.returncode != 0:
        msg = res.stderr.decode(errors="replace").strip().splitlines()
        raise AudioError(f"Could not encode audio: {msg[-1] if msg else 'unknown ffmpeg error'}")


def save_mp3_and_wav(samples: np.ndarray, wav_path: Path, mp3_path: Path) -> None:
    encode_audio(samples, wav_path, fmt="wav")
    encode_audio(samples, mp3_path, fmt="mp3")


# ---------------------------------------------------------------------------
# signal utilities
# ---------------------------------------------------------------------------

def to_stereo(x: np.ndarray) -> np.ndarray:
    if x.ndim == 1:
        x = x[:, None]
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    return x.astype(np.float32, copy=False)


def to_mono(x: np.ndarray) -> np.ndarray:
    if x.ndim == 1:
        return x.astype(np.float32, copy=False)
    return x.mean(axis=1).astype(np.float32, copy=False)


def peak_normalize(x: np.ndarray, peak: float = 0.95) -> np.ndarray:
    m = float(np.max(np.abs(x))) if x.size else 0.0
    if m < 1e-7:
        return x
    return (x * (peak / m)).astype(np.float32)


def trim_silence(x: np.ndarray, sr: int = SR, threshold_db: float = -42.0, pad: float = 0.08) -> np.ndarray:
    mono = np.abs(to_mono(x))
    if mono.size == 0:
        return x
    # smooth envelope in 20 ms frames
    hop = max(1, int(sr * 0.02))
    n = mono.size // hop
    if n == 0:
        return x
    env = np.sqrt(np.mean(mono[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    thresh = max(env.max() * (10 ** (threshold_db / 20)), 1e-5)
    idx = np.flatnonzero(env > thresh)
    if idx.size == 0:
        return x
    start = max(0, int(idx[0] * hop - pad * sr))
    end = min(len(x), int((idx[-1] + 1) * hop + pad * sr))
    return x[start:end]


def highpass(x: np.ndarray, sr: int = SR, cutoff: float = 80.0, order: int = 2) -> np.ndarray:
    if len(x) < 32:
        return x
    sos = signal.butter(order, cutoff, btype="highpass", fs=sr, output="sos")
    return signal.sosfilt(sos, x, axis=0).astype(np.float32)


def fade_edges(x: np.ndarray, sr: int = SR, ms: float = 8.0) -> np.ndarray:
    n = min(int(sr * ms / 1000.0), len(x) // 2)
    if n <= 1:
        return x
    ramp = np.linspace(0.0, 1.0, n, dtype=np.float32)
    y = x.copy()
    y[:n] *= ramp[:, None] if y.ndim == 2 else ramp
    y[-n:] *= ramp[::-1][:, None] if y.ndim == 2 else ramp[::-1]
    return y


def waveform(samples: np.ndarray, buckets: int = 160) -> list[float]:
    mono = np.abs(to_mono(samples))
    if mono.size == 0:
        return [0.0] * buckets
    buckets = max(24, min(buckets, 400))
    edges = np.linspace(0, mono.size, buckets + 1).astype(int)
    out = np.zeros(buckets, dtype=np.float64)
    for i in range(buckets):
        a, b = edges[i], max(edges[i] + 1, edges[i + 1])
        seg = mono[a:b]
        if seg.size == 0:
            continue
        rms = float(np.sqrt(np.mean(seg.astype(np.float64) ** 2)))
        peak = float(np.max(seg))
        out[i] = 0.62 * rms + 0.38 * peak
    # compress the dynamic range so quiet verses still look pretty
    ref = float(np.percentile(out, 98)) if np.any(out > 0) else 1.0
    out = np.clip(out / max(ref, 1e-6), 0.0, 1.2)
    out = np.power(out, 0.62)
    mx = float(out.max()) or 1.0
    out = np.clip(out / mx, 0.0, 1.0)
    return [round(float(v), 3) for v in out]


def _envelope(samples: np.ndarray, sr: int, fps: int = 100) -> np.ndarray:
    mono = np.abs(to_mono(samples))
    hop = max(1, sr // fps)
    n = mono.size // hop
    if n == 0:
        return np.zeros(1, dtype=np.float64)
    env = np.sqrt(np.mean(mono[: n * hop].reshape(n, hop).astype(np.float64) ** 2, axis=1) + 1e-10)
    return env


def auto_align_offset_ms(vocal: np.ndarray, guide: np.ndarray, sr: int = SR, max_offset_s: float = 15.0) -> tuple[float, float]:
    """Find how many milliseconds ``vocal`` is delayed relative to ``guide``.

    Positive result means the vocal recording starts *later* than the guide, so the
    returned offset is directly usable as the mix delay for the vocal.
    Returns (offset_ms, confidence 0..1).
    """
    fps = 100
    ev = _envelope(vocal, sr, fps)
    eg = _envelope(guide, sr, fps)
    # trim long leading silence so short takes align against the right part of the guide
    def _norm(e: np.ndarray) -> np.ndarray:
        e = np.log1p(e / (np.percentile(e, 95) + 1e-6) * 20.0)
        e = e - e.mean()
        s = e.std()
        return e / s if s > 1e-8 else e
    ev_n, eg_n = _norm(ev), _norm(eg)
    # correlate(ev, eg)[lag] = sum_t ev[t + lag] * eg[t]
    corr = signal.correlate(ev_n, eg_n, mode="full", method="fft")
    lags = signal.correlation_lags(len(ev_n), len(eg_n), mode="full")
    max_lag = int(max_offset_s * fps)
    mask = np.abs(lags) <= max_lag
    corr_m, lags_m = corr[mask], lags[mask]
    if corr_m.size == 0:
        return 0.0, 0.0
    best = int(np.argmax(corr_m))
    best_lag = int(lags_m[best])
    denom = float(np.sqrt(np.sum(ev_n ** 2) * np.sum(eg_n ** 2))) or 1.0
    confidence = float(np.clip(corr_m[best] / denom, 0.0, 1.0))
    # offset semantics: vocal[t] ~= guide[t - d]  =>  ev[t] ~= eg[t - d]
    # correlate(ev, eg) peaks at lag = d because ev[t + d] ~= eg[t]
    offset_ms = float(best_lag * 1000.0 / fps)
    return offset_ms, confidence


def mix_audio(
    instrumental: np.ndarray,
    vocal: np.ndarray,
    *,
    vocal_gain_db: float = 0.0,
    inst_gain_db: float = 0.0,
    offset_ms: float = 0.0,
    polish: bool = True,
    sr: int = SR,
    target_duration: float | None = None,
) -> np.ndarray:
    """Delay the vocal by offset_ms (negative = trim the start of the vocal) and mix."""
    inst = to_stereo(instrumental).astype(np.float32, copy=True)
    voc = to_stereo(vocal).astype(np.float32, copy=True)
    if polish:
        voc = highpass(voc, sr, 85.0)

    shift = int(round(offset_ms * sr / 1000.0))
    if shift >= 0:
        mixed = np.zeros((max(len(inst), shift + len(voc)), 2), dtype=np.float32)
        mixed[: len(inst)] += inst * (10 ** (inst_gain_db / 20.0))
        mixed[shift: shift + len(voc)] += voc * (10 ** (vocal_gain_db / 20.0))
    else:
        cut = min(-shift, len(voc))
        voc_trimmed = voc[cut:]
        mixed = np.zeros((max(len(inst), len(voc_trimmed)), 2), dtype=np.float32)
        mixed[: len(inst)] += inst * (10 ** (inst_gain_db / 20.0))
        mixed[: len(voc_trimmed)] += voc_trimmed * (10 ** (vocal_gain_db / 20.0))

    if target_duration:
        want = int(round(target_duration * sr))
        if len(mixed) > want:
            # keep a tiny tail for natural decay, never longer than 0.5 s past the song
            mixed = mixed[: min(len(mixed), want + int(0.35 * sr))]
        elif len(mixed) < want:
            mixed = np.vstack([mixed, np.zeros((want - len(mixed), 2), dtype=np.float32)])

    peak = float(np.max(np.abs(mixed))) if mixed.size else 0.0
    if peak > 0.97:
        # transparent peak limiting: scale the whole mix just enough to avoid clipping
        mixed = mixed * (0.95 / peak)
    if len(mixed) > sr // 20:
        mixed = fade_edges(mixed, sr, 6.0)
    return mixed.astype(np.float32)


def estimate_vocal_median_f0(samples: np.ndarray, sr: int = SR) -> float:
    """Rough autocorrelation F0 estimate, used only for the lightweight timbre fallback."""
    mono = to_mono(samples).astype(np.float64)
    if mono.size < sr // 2:
        return 0.0
    seg_len = int(sr * 0.05)
    hop = int(sr * 0.1)
    f0s: list[float] = []
    lo, hi = int(sr / 600), int(sr / 75)
    for start in range(0, mono.size - seg_len, hop):
        seg = mono[start: start + seg_len]
        rms = float(np.sqrt(np.mean(seg ** 2)))
        if rms < 0.01:
            continue
        seg = seg - seg.mean()
        ac = signal.correlate(seg, seg, mode="full", method="fft")[seg_len - 1:]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0]
        region = ac[lo:hi]
        if region.size == 0:
            continue
        peak_idx = int(np.argmax(region))
        if region[peak_idx] > 0.45:
            f0s.append(sr / (lo + peak_idx))
    return float(np.median(f0s)) if f0s else 0.0
