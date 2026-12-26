"""Vocal removal: Demucs (htdemucs) with a quick center-channel DSP fallback."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, Callable

import numpy as np
from scipy import signal

from . import audio, config, db

ProgressFn = Callable[[float, str], None]

_PERCENT_RE = re.compile(r"(\d{1,3})%\|")
_TRACK_LOCKS: dict[str, threading.Lock] = {}
_TRACK_LOCKS_GUARD = threading.Lock()


def _track_lock(track_id: str) -> threading.Lock:
    with _TRACK_LOCKS_GUARD:
        return _TRACK_LOCKS.setdefault(track_id, threading.Lock())


def separate_track(track_id: str, *, engine: str = "demucs", progress: ProgressFn | None = None) -> dict[str, Any]:
    """Separate a track into instrumental.wav + vocals.wav and persist the stems."""
    report = progress or (lambda p, s: None)
    track = db.get_track(track_id)
    if not track:
        raise RuntimeError("Track not found")
    lock = _track_lock(track_id)
    with lock:
        tdir = config.track_dir(track_id)
        inst_path = tdir / "instrumental.wav"
        voc_path = tdir / "vocals.wav"
        chosen_engine = engine
        used_fallback = False
        fallback_reason = ""
        report(4, "Reading the track…")

        if engine == "dsp":
            inst, voc = _separate_dsp(track["file_path"], report)
            chosen_engine = "dsp"
        else:
            try:
                inst, voc = _separate_demucs(track["file_path"], tdir, report)
                chosen_engine = "htdemucs"
            except Exception as exc:  # noqa: BLE001 - fall back to DSP for any engine failure
                fallback_reason = str(exc)[:500]
                print(f"[separation] Demucs failed for {track_id}: {exc}", file=sys.stderr, flush=True)
                report(20, "AI engine unavailable — using Quick DSP instead…")
                inst, voc = _separate_dsp(track["file_path"], report)
                chosen_engine = "dsp-fallback"
                used_fallback = True

        report(95, "Saving your stems…")
        inst = audio.to_stereo(inst)
        voc = audio.to_stereo(voc)
        inst = audio.peak_normalize(inst, 0.96) if float(np.max(np.abs(inst))) > 0.97 else inst
        voc = audio.peak_normalize(voc, 0.93)
        audio.encode_audio(inst, inst_path, fmt="wav")
        audio.encode_audio(voc, voc_path, fmt="wav")

        inst_wave = audio.waveform(inst)
        voc_wave = audio.waveform(voc)
        db.update_track(
            track_id,
            instrumental_path=str(inst_path),
            vocals_path=str(voc_path),
            separated_at=db.now_iso(),
            separation_engine=chosen_engine,
            inst_wave_json=inst_wave,
            vocal_wave_json=voc_wave,
        )
        # tidy transient Demucs files
        shutil.rmtree(tdir / "demucs_out", ignore_errors=True)
        try:
            (tdir / "separate_src.wav").unlink(missing_ok=True)
        except OSError:
            pass
        report(100, "Stems are ready ✨")
        result: dict[str, Any] = {"engine": chosen_engine, "fallback": used_fallback}
        if fallback_reason:
            result["fallback_reason"] = fallback_reason
        return result


def _separate_demucs(src: str, tdir: Path, report: ProgressFn) -> tuple[np.ndarray, np.ndarray]:
    if not config.VENV_PY.exists():
        raise RuntimeError("The Demucs environment is missing (.venv).")
    report(8, "Warming up the AI band…")
    source_wav = tdir / "separate_src.wav"
    raw = audio.decode_audio(src)
    audio.encode_audio(raw, source_wav, fmt="wav")
    out_dir = tdir / "demucs_out"
    shutil.rmtree(out_dir, ignore_errors=True)

    device = os.environ.get("VOCOLEX_DEMUCS_DEVICE")
    if not device:
        device = "mps" if sys.platform == "darwin" else "cpu"

    def run(dev: str) -> tuple[int, str]:
        cmd = [
            str(config.VENV_PY), "-m", "demucs",
            "-n", config.DEMUCS_MODEL,
            "--two-stems", "vocals",
            "-d", dev,
            "--filename", "{stem}.{ext}",
            "-o", str(out_dir),
            str(source_wav),
        ]
        env = dict(os.environ)
        env["PYTHONUNBUFFERED"] = "1"
        env.setdefault("OMP_NUM_THREADS", "6")
        proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, bufsize=0, env=env, cwd=str(config.ROOT)
        )
        tail = ""
        last_pct = -1
        buf = b""
        assert proc.stdout is not None
        while True:
            chunk = proc.stdout.read(512)
            if not chunk:
                break
            buf += chunk
            text = buf.decode("utf-8", errors="ignore")
            for m in _PERCENT_RE.finditer(text):
                pct = int(m.group(1))
                if pct != last_pct:
                    last_pct = pct
                    report(12 + pct * 0.8, "Lifting the vocals out of the mix…")
            # keep the rolling tail for error diagnostics
            tail = (tail + text[-2000:])[-4000:]
            # keep incomplete trailing line in the buffer
            parts = re.split(r"[\r\n]", text)
            buf = parts[-1].encode("utf-8", errors="ignore")[-256:]
        code = proc.wait()
        return code, tail

    code, log = run(device)
    if code != 0 and device != "cpu":
        # MPS/GPU can be picky about unusual ops — retry on CPU transparently
        shutil.rmtree(out_dir, ignore_errors=True)
        report(12, "Retrying on CPU…")
        code, log = run("cpu")
    if code != 0:
        raise RuntimeError(f"Demucs exited with code {code}: {log[-300:]}")

    # With --filename "{stem}.{ext}" Demucs writes all tracks flat into <out>/<model>/
    stem_dir = out_dir / config.DEMUCS_MODEL
    voc_file = stem_dir / "vocals.wav"
    inst_file = stem_dir / "no_vocals.wav"
    if not voc_file.exists() or not inst_file.exists():
        raise RuntimeError("Demucs did not produce the expected stem files.")
    report(93, "Polishing your stems…")
    inst = audio.decode_audio(inst_file)
    voc = audio.decode_audio(voc_file)
    return inst, voc


def _separate_dsp(src: str, report: ProgressFn) -> tuple[np.ndarray, np.ndarray]:
    """Fast center-channel removal with spectral weighting (no AI needed)."""
    report(30, "Analysing the stereo field…")
    x = audio.decode_audio(src)
    left, right = x[:, 0].astype(np.float64), x[:, 1].astype(np.float64)
    mid, side = (left + right) / 2.0, (left - right) / 2.0
    report(58, "Cancelling the centre vocal…")
    sr = audio.SR
    side_energy = float(np.sqrt(np.mean(side ** 2)))
    mid_energy = float(np.sqrt(np.mean(mid ** 2)) + 1e-9)
    if side_energy / mid_energy < 0.02:
        # mono source: cut the vocal band and call it a day
        sos_v = signal.butter(2, [260, 4200], btype="bandpass", fs=sr, output="sos")
        voc_est = signal.sosfilt(sos_v, mid) * 0.82
        inst = np.stack([left - voc_est, right - voc_est], axis=1)
        voc = np.stack([voc_est, voc_est], axis=1)
        return inst.astype(np.float32), voc.astype(np.float32)

    n_fft, hop = 4096, 1024
    _, _, ZM = signal.stft(mid, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    _, _, ZS = signal.stft(side, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    mag_m = np.abs(ZM)
    mag_s = np.abs(ZS)
    # smooth the magnitudes so the mask doesn't flicker between frames
    mag_m_s = signal.medfilt(mag_m, kernel_size=(1, 5)) if mag_m.shape[1] > 5 else mag_m
    mag_s_s = signal.medfilt(mag_s, kernel_size=(1, 5)) if mag_s.shape[1] > 5 else mag_s
    power_m, power_s = mag_m_s ** 2, mag_s_s ** 2
    center_ratio = power_m / (power_m + 2.2 * power_s + 1e-12)
    mask = np.clip((center_ratio - 0.32) / 0.5, 0.0, 1.0) ** 1.25
    _, voc_c = signal.istft(ZM * mask, fs=sr, nperseg=n_fft, noverlap=n_fft - hop)
    n = len(mid)
    voc_c = np.pad(voc_c, (0, max(0, n - len(voc_c))))[:n]
    report(82, "Rebalancing bass and stereo width…")
    # put centre-panned bass back into the instrumental
    sos_lp = signal.butter(2, 170, btype="lowpass", fs=sr, output="sos")
    bass = signal.sosfilt(sos_lp, mid)
    inst_l = left - voc_c + bass * 0.9
    inst_r = right - voc_c + bass * 0.9
    inst = np.stack([inst_l, inst_r], axis=1)
    # voc_c is what was removed from the centre; add a little original mid so vocals feel full
    voc = np.stack([voc_c, voc_c], axis=1)
    return inst.astype(np.float32), voc.astype(np.float32)
