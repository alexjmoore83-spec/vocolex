"""Synthesises Vocolex's three original demo songs (with stems + synced lyrics).

Everything here is generated from scratch with numpy/scipy — no samples, no copyrighted audio.
The "vocal" is a stylised formant-synth lead that follows the lyric timing, so vocal removal,
karaoke and voice conversion all work out of the box on a fresh install.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

import numpy as np
from scipy import signal

from . import audio, config

SR = 44100
rng = np.random.default_rng(20260214)

VOWEL_FORMANTS = {
    "a": [(800, 80, 1.0), (1150, 90, 0.55), (2900, 120, 0.22), (3900, 130, 0.1)],
    "e": [(400, 65, 1.0), (1600, 85, 0.45), (2700, 120, 0.28), (3300, 130, 0.14)],
    "i": [(300, 55, 1.0), (2200, 95, 0.38), (3000, 130, 0.28), (3600, 140, 0.12)],
    "o": [(450, 70, 1.0), (800, 85, 0.55), (2830, 120, 0.16), (3800, 130, 0.08)],
    "u": [(325, 60, 1.0), (700, 80, 0.42), (2530, 120, 0.12), (3500, 130, 0.06)],
}


def midi_hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


def vowel_of(word: str) -> str:
    groups = re.findall(r"[aeiouy]+", word.lower())
    if not groups:
        return "a"
    g = groups[0]
    if g[0] in "aeiou":
        return g[0]
    # 'y' as vowel
    return "i" if "y" in g else "a"


def syllable_split(line: str) -> list[str]:
    """Very light English syllable splitter that is good enough for formant singing."""
    words = re.findall(r"[A-Za-z']+", line)
    out: list[str] = []
    for word in words:
        w = word.lower().replace("'", "")
        if len(w) <= 3:
            out.append(w)
            continue
        parts = re.findall(r"[^aeiouy]*[aeiouy]+(?:[^aeiouy](?=[aeiouy]))?", w)
        if not parts:
            out.append(w)
        else:
            out.extend(parts)
    # keep one note per word for tiny words, merge ultra-short fragments
    merged: list[str] = []
    for p in out:
        if merged and len(p) <= 1 and len(p) > 0 and p in "aeiouy":
            merged[-1] += p
        else:
            merged.append(p)
    return merged or words


# ---------------------------------------------------------------------------
# instruments
# ---------------------------------------------------------------------------

def stereo(dur: float) -> np.ndarray:
    return np.zeros((int(dur * SR) + 1, 2), dtype=np.float64)


def add(buf: np.ndarray, start_s: float, sig: np.ndarray, gain: float = 1.0, pan: float = 0.5) -> None:
    """Add a mono (or stereo) signal at start_s. pan 0=left, 1=right."""
    i0 = int(round(start_s * SR))
    if i0 >= len(buf) or len(sig) == 0:
        return
    n = min(len(sig), len(buf) - i0)
    if sig.ndim == 2:
        buf[i0: i0 + n] += sig[:n] * gain
    else:
        left = math.cos(pan * math.pi / 2)
        right = math.sin(pan * math.pi / 2)
        buf[i0: i0 + n, 0] += sig[:n] * gain * left * 1.414
        buf[i0: i0 + n, 1] += sig[:n] * gain * right * 1.414


def env_adsr(n: int, a: float, d: float, s: float, r: float) -> np.ndarray:
    a_n, d_n, r_n = int(a * SR), int(d * SR), int(r * SR)
    s_n = max(0, n - a_n - d_n - r_n)
    en = np.concatenate([
        np.linspace(0, 1, max(1, a_n), endpoint=False),
        np.linspace(1, s, max(1, d_n), endpoint=False),
        np.full(s_n, s),
        np.linspace(s, 0, max(1, r_n)),
    ])
    if len(en) < n:
        en = np.pad(en, (0, n - len(en)))
    return en[:n]


def pad_chord(notes: list[int], dur: float, bright: float = 0.5) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    left = np.zeros_like(t)
    right = np.zeros_like(t)
    for m in notes:
        f = midi_hz(m)
        for det, side in [(-0.004, -1), (0.004, 1), (0.0, 0)]:
            ff = f * (1 + det)
            for k in range(1, 7):
                amp = (1.0 / k ** (2.2 - bright)) * math.exp(-k * 0.12 * (1 - bright))
                ph = 2 * math.pi * ff * k * t + 0.4 * k * side
                sig = amp * np.sin(ph)
                if side <= 0:
                    left += sig * (0.8 if side < 0 else 0.6)
                if side >= 0:
                    right += sig * (0.8 if side > 0 else 0.6)
    env = np.minimum(1.0, t / 0.35) * np.minimum(1.0, (dur - t) / 0.5)
    trem = 1 + 0.06 * np.sin(2 * np.pi * 0.35 * t)
    out = np.stack([left * env * trem, right * env * trem], axis=1) * 0.055
    return out


def pluck(freq: float, dur: float, bright: float = 1.0, decay: float = 1.8) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    env = np.exp(-t * decay * 2.6) * np.minimum(1.0, t / 0.004)
    sig = np.sin(2 * np.pi * freq * t + 1.6 * bright * np.exp(-t * 9) * np.sin(2 * np.pi * 2 * freq * t))
    sig += 0.35 * bright * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 7)
    sig += 0.16 * bright * np.sin(2 * np.pi * 3 * freq * t + 0.5) * np.exp(-t * 10)
    return sig * env


def soft_pluck(freq: float, dur: float) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    env = (1 - np.exp(-t * 90)) * np.exp(-t * 3.2)
    sig = np.sin(2 * np.pi * freq * t) + 0.45 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 5)
    sig += 0.2 * np.sin(2 * np.pi * 3 * freq * t) * np.exp(-t * 8)
    return sig * env


def bass_note(freq: float, dur: float, drive: float = 0.0) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    env = env_adsr(len(t), 0.008, 0.08, 0.72, min(0.12, dur * 0.4))
    sig = np.sin(2 * np.pi * freq * t)
    sig += 0.42 * np.sin(2 * np.pi * 2 * freq * t) * (0.6 + 0.4 * drive)
    sig += 0.18 * np.sin(2 * np.pi * 3 * freq * t) * (0.3 + 0.7 * drive)
    if drive > 0.4:
        sig = np.tanh(sig * (1.4 + drive)) * 0.82
    return sig * env


def kick(level: float = 1.0) -> np.ndarray:
    t = np.arange(int(0.34 * SR)) / SR
    f = 48 + 95 * np.exp(-t * 32)
    phase = 2 * np.pi * np.cumsum(f) / SR
    click = np.exp(-t * 800) * 0.35
    sig = np.sin(phase) * np.exp(-t * 11) + click * rng.normal(0, 1, len(t))
    return np.tanh(sig * 1.4) * 0.9 * level


def snare(level: float = 1.0, brushy: bool = False) -> np.ndarray:
    t = np.arange(int(0.28 * SR)) / SR
    noise = rng.normal(0, 1, len(t))
    sos = signal.butter(2, [900, 7500], btype="bandpass", fs=SR, output="sos")
    ns = signal.sosfilt(sos, noise) * np.exp(-t * (18 if not brushy else 26))
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 26) * 0.5
    return (ns * 0.55 + tone * 0.4) * level * (0.7 if brushy else 1.0)


def clap(level: float = 1.0) -> np.ndarray:
    t = np.arange(int(0.3 * SR)) / SR
    n = rng.normal(0, 1, len(t))
    env = np.zeros_like(t)
    for delay in (0.0, 0.012, 0.026):
        shifted = np.exp(-np.maximum(t - delay, 0) * 34) * (t >= delay)
        env += shifted
    sos = signal.butter(2, [1100, 5500], btype="bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, n) * env * 0.32 * level


def hat(open_: bool = False, level: float = 1.0) -> np.ndarray:
    t = np.arange(int((0.22 if open_ else 0.07) * SR)) / SR
    n = rng.normal(0, 1, len(t))
    sos = signal.butter(3, 7000, btype="highpass", fs=SR, output="sos")
    return signal.sosfilt(sos, n) * np.exp(-t * (12 if open_ else 75)) * 0.28 * level


def shaker(level: float = 1.0) -> np.ndarray:
    t = np.arange(int(0.09 * SR)) / SR
    n = rng.normal(0, 1, len(t))
    sos = signal.butter(2, [4500, 11000], btype="bandpass", fs=SR, output="sos")
    env = np.minimum(1, t / 0.025) * np.exp(-t * 38)
    return signal.sosfilt(sos, n) * env * 0.35 * level


def reverb(x: np.ndarray, wet: float = 0.16, decay: float = 2.2, predelay: float = 0.012, lp: float = 6500.0) -> np.ndarray:
    n_ir = int(decay * SR)
    t = np.arange(n_ir) / SR
    ir_env = np.exp(-t * (6.9 / decay))
    r = np.random.default_rng(42)
    sos = signal.butter(2, lp, btype="lowpass", fs=SR, output="sos")
    pre = int(predelay * SR)
    out = np.zeros((len(x) + pre + n_ir + 1, 2), dtype=np.float64)
    for ch in range(2):
        ir = signal.sosfilt(sos, r.normal(0, 1, n_ir)) * ir_env
        ir[: int(0.008 * SR)] = 0
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
        wetsig = signal.fftconvolve(x[:, ch], ir, mode="full")
        out[pre: pre + len(wetsig), ch] += wetsig * wet
    out[: len(x)] += x
    return out


# ---------------------------------------------------------------------------
# formant-synth singer
# ---------------------------------------------------------------------------

def formant_gain(freq: float, vowel: str) -> float:
    g = 0.025
    for i, (fc, bw, amp) in enumerate(VOWEL_FORMANTS.get(vowel, VOWEL_FORMANTS["a"])):
        g += amp / (1 + ((freq - fc) / (bw * 0.72)) ** 2) ** 1.05
    return g


def sing_note(midi: float, dur: float, vowel: str, energy: float = 1.0, vibrato: float = 0.22, breath: float = 0.025) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    f0 = midi_hz(midi)
    vib_depth = vibrato * np.clip((t - 0.08) / 0.25, 0, 1)
    pitch = f0 * 2 ** (vib_depth * np.sin(2 * np.pi * 5.4 * t + 0.3) / 12)
    # tiny natural scoop into the note
    pitch *= 2 ** (-0.25 * np.exp(-t * 32) / 12)
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    sig = np.zeros(n, dtype=np.float64)
    k_max = int(min(6200, 9000) / f0)
    for k in range(1, k_max + 1):
        fk = k * f0 * (1 + 0.00012 * k * k)
        amp = formant_gain(fk, vowel) / (k ** 0.82)
        sig += amp * np.sin(k * phase + 0.37 * k)
    # breath noise shaped by formants
    noise = rng.normal(0, 1, n)
    sos = signal.butter(2, [500, 4500], btype="bandpass", fs=SR, output="sos")
    sig += signal.sosfilt(sos, noise) * breath * (1 + 3 * formant_gain(1800, vowel))
    sig *= np.clip(t / 0.045, 0, 1) * np.clip((dur - t) / 0.09, 0, 1)
    sig *= 1.0 - 0.12 * np.exp(-t * 4)
    rms = np.sqrt(np.mean(sig ** 2)) + 1e-9
    return sig / rms * 0.17 * energy


def sing_line(line: str, pitches: list[int], start: float, length_beats: float, beat: float, energy: float = 1.0, gap: float = 0.05) -> list[tuple[float, float, np.ndarray]]:
    """Render each syllable to a (start_seconds, gain, mono_signal) event list."""
    syllables = syllable_split(line)
    n = len(syllables)
    if n == 0:
        return []
    pitches = (pitches + pitches[-1:] * n)[:n]
    # musical rhythm weights: long-short shapes that feel sung
    base = [1.0, 0.62, 0.74, 0.92, 0.64, 0.86, 0.7, 1.05, 0.8, 1.0, 0.66, 0.9, 0.72]
    weights = np.array([base[i % len(base)] for i in range(n)], dtype=np.float64)
    if n >= 4:
        weights[-1] *= 1.45
        weights[-2] *= 1.15
    total = length_beats * 0.985
    gap_b = gap
    usable = max(0.5, total - gap_b * (n - 1))
    durs = usable * weights / weights.sum()
    events: list[tuple[float, float, np.ndarray]] = []
    cursor = start
    for i, syl in enumerate(syllables):
        vowel = vowel_of(syl)
        d_beats = max(0.18, durs[i])
        sig = sing_note(pitches[i], d_beats * beat, vowel, energy=energy * (1.12 if i == n - 1 else 1.0), vibrato=0.24 if d_beats > 0.8 else 0.12)
        events.append((cursor * beat, 1.0, sig))
        cursor += d_beats + gap_b
    # consonant-like soft noise ticks at the start of words
    return events


def render_vocal(events: list[tuple[float, float, np.ndarray]], total_dur: float) -> np.ndarray:
    buf = stereo(total_dur)
    for start_s, gain, sig in events:
        i0 = int(start_s * SR)
        n = min(len(sig), len(buf) - i0)
        if n > 0:
            buf[i0: i0 + n, 0] += sig[:n] * gain
            buf[i0: i0 + n, 1] += sig[:n] * gain
    return buf


# ---------------------------------------------------------------------------
# song arrangements
# ---------------------------------------------------------------------------

def _chord_at(prog: list[list[int]], bar: int) -> list[int]:
    return prog[bar % len(prog)]


def build_song(spec: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, float]:
    bpm = spec["bpm"]
    beat = 60.0 / bpm
    bars = spec["bars"]
    total_beats = bars * 4
    total_s = total_beats * beat
    prog = spec["prog"]
    roots = spec["roots"]
    style = spec["style"]

    inst = stereo(total_s + 0.4)
    vocal_events: list[tuple[float, float, np.ndarray]] = []
    v_events = []
    for line in spec["lines"]:
        v_events.extend(sing_line(line["text"], line["pitches"], line["beat"], line["beats"], beat, energy=line.get("energy", 1.0)))
    # drums / bass / arps / pads are arranged in three energy regions
    for bar in range(bars):
        b0 = bar * 4
        chords = _chord_at(prog, bar)
        root = roots[bar % len(roots)]
        energy = spec["energy"][bar] if bar < len(spec["energy"]) else 0.6
        # ---- pad (all sections, brighter in chorus)
        pad = pad_chord(chords, 4 * beat + 0.15, bright=0.35 + 0.35 * energy)
        add(inst, b0 * beat, pad, gain=0.72 + 0.25 * energy)
        # ---- arpeggio / plucks
        arp_notes = chords + [m + 12 for m in chords]
        pattern = spec["arp_pattern"](bar) if callable(spec.get("arp_pattern")) else [0, 2, 1, 3, 2, 4, 3, 2]
        steps_per_bar = 8 if style != "pop" else 16
        for s in range(steps_per_bar):
            if energy <= 0.25 and s % 2 == 1 and style != "acoustic":
                continue
            idx = pattern[s % len(pattern)] % len(arp_notes)
            note = arp_notes[idx] + 12
            st = (b0 + s * 4.0 / steps_per_bar) * beat
            if style == "acoustic":
                sig = soft_pluck(midi_hz(note), 1.3)
                gain = 0.26 * (0.75 + 0.45 * energy)
                pan = 0.34 + 0.32 * ((s * 3) % 4) / 3
            elif style == "pop":
                sig = pluck(midi_hz(note), 0.55, bright=1.25, decay=2.4)
                gain = 0.19 * (0.55 + 0.6 * energy) * (0.8 if s % 2 else 1.0)
                pan = 0.25 if s % 2 == 0 else 0.75
            else:
                sig = pluck(midi_hz(note), 0.9, bright=0.85, decay=1.5)
                gain = 0.17 * (0.65 + 0.45 * energy)
                pan = 0.3 if s % 2 == 0 else 0.7
            add(inst, st, sig, gain=gain, pan=pan)
        # ---- bass
        if bar >= spec.get("bass_from", 0) and not (energy <= 0.2):
            bass_f = midi_hz(root)
            if style == "pop":
                for e in range(8):
                    if e in (3, 6) and energy > 0.7:
                        continue
                    add(inst, (b0 + e * 0.5) * beat, bass_note(bass_f * (2 if e in (3,) else 1), 0.5 * beat * 0.9, drive=0.85), gain=0.34, pan=0.5)
            elif style == "acoustic":
                add(inst, b0 * beat, bass_note(bass_f, 1.7 * beat, drive=0.1), gain=0.36)
                add(inst, (b0 + 2.5) * beat, bass_note(bass_f * 1.5, 1.2 * beat, drive=0.1), gain=0.28)
            else:
                add(inst, b0 * beat, bass_note(bass_f, 1.4 * beat, drive=0.35), gain=0.34)
                add(inst, (b0 + 2) * beat, bass_note(bass_f, 1.5 * beat, drive=0.35), gain=0.31)
                if energy > 0.7:
                    add(inst, (b0 + 3.5) * beat, bass_note(bass_f, 0.45 * beat, drive=0.35), gain=0.25)
        # ---- drums
        if style == "pop":
            for b in range(4):
                add(inst, (b0 + b) * beat, kick(1.0 if b in (0, 2) else 0.8), gain=0.44, pan=0.5)
            for s in range(16):
                add(inst, (b0 + s * 0.25) * beat, hat(open_=(s == 14), level=0.75 + 0.25 * energy), gain=0.38 * (0.6 + 0.5 * energy), pan=0.62 if s % 2 else 0.4)
            for b in (1, 3):
                add(inst, (b0 + b) * beat, clap(1.0), gain=0.55, pan=0.5)
                add(inst, (b0 + b) * beat, snare(0.7), gain=0.36, pan=0.5)
            if bar >= spec.get("drums_from", 1):
                for b in range(4):
                    add(inst, (b0 + b) * beat, clap(0.55), gain=0.3, pan=0.5)
        elif style == "acoustic":
            if energy > 0.25 and bar >= spec.get("drums_from", 2):
                add(inst, b0 * beat, kick(0.8), gain=0.27, pan=0.5)
                add(inst, (b0 + 2) * beat, kick(0.7), gain=0.23, pan=0.5)
                add(inst, (b0 + 1) * beat, snare(0.65, brushy=True), gain=0.3, pan=0.48)
                add(inst, (b0 + 3) * beat, snare(0.65, brushy=True), gain=0.3, pan=0.48)
            if bar >= spec.get("drums_from", 2):
                for s in range(8):
                    add(inst, (b0 + s * 0.5) * beat, shaker(1.0), gain=0.26 * (0.65 + 0.4 * energy), pan=0.64)
        else:  # dream pop
            if bar >= spec.get("drums_from", 2):
                add(inst, (b0 + 0) * beat, kick(0.95), gain=0.38, pan=0.5)
                add(inst, (b0 + 1.5) * beat, kick(0.65), gain=0.26, pan=0.5)
                if energy > 0.55:
                    add(inst, (b0 + 2) * beat, kick(0.9), gain=0.35, pan=0.5)
                    add(inst, (b0 + 3.5) * beat, kick(0.6), gain=0.22, pan=0.5)
                add(inst, (b0 + 1) * beat, snare(0.62, brushy=True), gain=0.31, pan=0.5)
                add(inst, (b0 + 3) * beat, snare(0.72, brushy=True), gain=0.34, pan=0.5)
                if energy > 0.65:
                    add(inst, (b0 + 3) * beat, clap(0.65), gain=0.36, pan=0.5)
                for s in range(8):
                    add(inst, (b0 + s * 0.5) * beat, hat(level=0.8), gain=0.3 * (0.55 + 0.5 * energy), pan=0.63 if s % 2 else 0.4)
                if energy > 0.6:
                    for s in (3, 7, 11, 15):
                        add(inst, (b0 + s * 0.25) * beat, hat(level=0.5), gain=0.17, pan=0.58)

    # extra ear-candy hooks
    if spec.get("riff"):
        for start_beat, midi, dur_beats, gain in spec["riff"]:
            add(inst, start_beat * beat, pluck(midi_hz(midi), dur_beats * beat, bright=1.1, decay=1.2), gain=gain, pan=0.58)

    # sidechain-ish shimmer: light highpass on instruments
    inst = reverb(inst, wet=0.12 if style != "acoustic" else 0.16, decay=1.6, lp=6000)
    # stereo widening via subtle mid/side
    mid = (inst[:, 0] + inst[:, 1]) / 2
    side = (inst[:, 0] - inst[:, 1]) / 2 * 1.18
    inst = np.stack([mid + side, mid - side], axis=1)

    # vocal stem with plate-ish reverb + subtle double
    voc = render_vocal(v_events, total_s + 0.4)
    voc = reverb(voc, wet=0.2, decay=1.9, predelay=0.02, lp=5500)
    # gentle tonal EQ: high-pass and presence
    sos_hp = signal.butter(2, 95, btype="highpass", fs=SR, output="sos")
    voc = signal.sosfilt(sos_hp, voc, axis=0)
    # trim to exact length
    n_total = int(total_s * SR)
    voc = voc[:n_total].astype(np.float32)
    inst = inst[:n_total].astype(np.float32)
    voc = audio.peak_normalize(voc, 0.88)
    # normalize instrumental RMS to a healthy level, keeping peaks under control
    rms = float(np.sqrt(np.mean(inst ** 2))) + 1e-9
    inst = inst * min(0.16 / rms, 0.97 / (float(np.max(np.abs(inst))) + 1e-9))
    return inst.astype(np.float32), voc.astype(np.float32), total_s


# ---------------------------------------------------------------------------
# demo specs
# ---------------------------------------------------------------------------

BPM_NOTE = {  # just a few handy midi values
    "B1": 35, "C2": 36, "D2": 38, "E2": 40, "F#2": 42, "G2": 43, "A2": 45, "B2": 47,
    "C#3": 49, "D3": 50, "E3": 52, "F#3": 54, "G3": 55, "A3": 57, "B3": 59, "C#4": 61,
    "D4": 62, "E4": 64, "F#4": 66, "G#4": 68, "A4": 69, "B4": 71, "C#5": 73, "D5": 74, "E5": 76,
}


def _energy(bars: int, sections: list[tuple[int, int, float]]) -> list[float]:
    out = [0.5] * bars
    for a, b, val in sections:
        for i in range(a, b):
            if 0 <= i < bars:
                out[i] = val
    return out


def _riff_0(_bar: int) -> list[int]:
    return [0, 2, 1, 3, 2, 4, 3, 2]


def _riff_pop(bar: int) -> list[int]:
    return [0, 3, 1, 2, 3, 1, 2, 0] if bar % 2 == 0 else [0, 2, 3, 1, 2, 3, 1, 2]


def _riff_acoustic(bar: int) -> list[int]:
    return [0, 2, 3, 2, 1, 3, 2, 4] if bar % 2 == 0 else [0, 2, 4, 3, 2, 3, 1, 2]


def _line(text: str, beat: float, pitches: list[int], energy: float = 1.0, beats: float = 7.5) -> dict[str, Any]:
    return {"text": text, "beat": beat, "pitches": pitches, "energy": energy, "beats": beats}


def demo_specs() -> list[dict[str, Any]]:
    return [
        {
            "slug": "midnight-bloom",
            "title": "Midnight Bloom",
            "artist": "Luna Vale",
            "bpm": 100,
            "bars": 24,
            "cover_seed": 0,
            "style": "dream",
            "prog": [[47, 50, 54, 59], [43, 47, 50, 55], [50, 54, 57, 62], [45, 49, 52, 57]],
            "roots": [35, 31, 38, 33],
            "arp_pattern": _riff_0,
            "drums_from": 2,
            "bass_from": 2,
            "energy": _energy(24, [(0, 4, 0.32), (4, 12, 0.62), (12, 20, 0.9), (20, 24, 0.35)]),
            "lines": [
                _line("Neon whispers on my window pane", 16, [59, 61, 62, 64, 62, 64, 66, 64, 62]),
                _line("You call my name like summer rain", 24, [59, 62, 64, 66, 64, 62, 64, 61]),
                _line("I bloom in colors I can't explain", 32, [59, 61, 62, 66, 64, 62, 64, 66, 64]),
                _line("Midnight bloom, I'm not the same", 40, [62, 64, 66, 69, 66, 64, 66, 64]),
                _line("Oh, hold me in the afterglow", 48, [66, 69, 71, 73, 71, 69, 71, 73, 71], energy=1.16),
                _line("Every little star is saying go", 56, [69, 69, 71, 69, 66, 69, 71, 73, 71], energy=1.16),
                _line("Paint my heart in pink and gold", 64, [66, 69, 71, 74, 73, 71, 69, 71], energy=1.2),
                _line("Midnight bloom, watch me unfold", 72, [71, 69, 71, 73, 74, 73, 71, 69], energy=1.2, beats=7.3),
            ],
            "riff": [(80.0, 78, 1.0, 0.15), (81.5, 76, 0.9, 0.14), (83.0, 74, 1.2, 0.15), (85.0, 71, 2.2, 0.16), (88.0, 74, 1.0, 0.13), (89.5, 73, 0.9, 0.12), (91.0, 71, 1.0, 0.12), (92.5, 69, 2.3, 0.13)],
        },
        {
            "slug": "sugar-static",
            "title": "Sugar Static",
            "artist": "The Cherry Bombs",
            "bpm": 124,
            "bars": 22,
            "cover_seed": 2,
            "style": "pop",
            "prog": [[52, 56, 59, 64], [47, 51, 54, 59], [49, 52, 56, 61], [45, 49, 52, 57]],
            "roots": [40, 35, 37, 33],
            "arp_pattern": _riff_pop,
            "drums_from": 0,
            "bass_from": 0,
            "energy": _energy(22, [(0, 2, 0.55), (2, 10, 0.78), (10, 18, 1.0), (18, 22, 0.62)]),
            "lines": [
                _line("Turn it up, I'm feeling electric", 8, [64, 64, 66, 68, 68, 66, 64, 66, 64], energy=0.95),
                _line("Cherry lips and a heart of plastic", 16, [64, 66, 68, 69, 68, 66, 68, 69, 66], energy=0.98),
                _line("Dancing on the ceiling, baby", 24, [66, 68, 69, 71, 69, 68, 66, 68, 66], energy=1.0),
                _line("You and me are sugar static", 32, [68, 68, 69, 71, 69, 68, 66, 64], energy=1.04),
                _line("Pop, pop, shine like a firework", 40, [71, 71, 73, 73, 71, 68, 71, 73], energy=1.18),
                _line("Spin me round until it hurts", 48, [71, 73, 74, 73, 71, 68, 71], energy=1.16),
                _line("Sweet like honey, loud like thunder", 56, [71, 71, 73, 71, 68, 69, 71, 73, 71], energy=1.2),
                _line("Sugar static, pull me under", 64, [73, 71, 69, 68, 66, 68, 69, 71, 68], energy=1.2, beats=7.3),
            ],
            "riff": [(70.5, 76, 0.5, 0.14), (72.0, 78, 0.5, 0.14), (72.75, 76, 0.6, 0.13), (74.0, 73, 0.9, 0.14), (75.0, 74, 1.8, 0.12)],
        },
        {
            "slug": "golden-hour",
            "title": "Golden Hour",
            "artist": "Mira Sol",
            "bpm": 84,
            "bars": 24,
            "cover_seed": 1,
            "style": "acoustic",
            "prog": [[43, 47, 50, 55], [50, 54, 57, 62], [40, 47, 52, 55], [36, 43, 48, 52, 55]],
            "roots": [43, 38, 40, 36],
            "arp_pattern": _riff_acoustic,
            "drums_from": 2,
            "bass_from": 2,
            "energy": _energy(24, [(0, 4, 0.35), (4, 12, 0.66), (12, 20, 0.9), (20, 24, 0.42)]),
            "lines": [
                _line("Peach light spilling on the avenue", 16, [59, 61, 62, 64, 66, 64, 62, 61, 59], energy=0.95),
                _line("Coffee cooling, thinking of you", 24, [59, 62, 64, 62, 59, 62, 64, 62], energy=0.98),
                _line("Sunday vinyl spinning slow", 32, [62, 64, 66, 64, 62, 64, 62], energy=1.0),
                _line("Stay right here, don't let me go", 40, [62, 64, 66, 64, 62, 61, 59, 57], energy=1.02),
                _line("Oh, golden hour, you glow like a dream", 48, [64, 66, 67, 69, 71, 69, 66, 67, 69, 66], energy=1.12, beats=7.5),
                _line("Soft little moments, you and me", 56, [64, 66, 67, 69, 69, 66, 67, 69, 66], energy=1.12),
                _line("Hold my hand, we've got nowhere to be", 64, [66, 69, 71, 69, 66, 67, 69, 66, 64, 62], energy=1.15),
                _line("Golden hour, stay here with me", 72, [64, 66, 67, 69, 66, 64, 62, 64], energy=1.15, beats=7.3),
            ],
            "riff": [(80.0, 71, 1.0, 0.13), (82.0, 69, 1.0, 0.13), (84.0, 67, 1.0, 0.13), (86.0, 66, 1.4, 0.13), (88.0, 64, 1.0, 0.12), (90.0, 66, 1.0, 0.12), (92.0, 67, 2.3, 0.13)],
        },
    ]


def _lyrics_for_spec(spec: dict[str, Any]) -> list[dict[str, Any]]:
    beat = 60.0 / spec["bpm"]
    lines = []
    for line in spec["lines"]:
        start = line["beat"] * beat
        end = (line["beat"] + line["beats"]) * beat
        lines.append({"start": round(start, 2), "end": round(end, 2), "text": line["text"]})
    return lines


def generate_demo_library(*, force: bool = False) -> list[dict[str, Any]]:
    """Generate demo audio files (cached in data/demo) and return metadata records."""
    records: list[dict[str, Any]] = []
    manifest_path = config.DEMO_DIR / "manifest.json"
    manifest: dict[str, Any] = {}
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text())
        except Exception:
            manifest = {}

    for spec in demo_specs():
        slug = spec["slug"]
        folder = config.DEMO_DIR / slug
        folder.mkdir(parents=True, exist_ok=True)
        inst_path = folder / "instrumental.wav"
        voc_path = folder / "vocals.wav"
        orig_path = folder / "original.mp3"
        cached = manifest.get(slug)
        if force or not cached or not all(p.exists() for p in (inst_path, voc_path, orig_path)):
            print(f"[demo] generating '{spec['title']}'…", flush=True)
            inst, voc, duration = build_song(spec)
            # original mix = instrumental + vocal, light master
            mix = inst * 0.92 + voc * 0.95
            peak = float(np.max(np.abs(mix)))
            if peak > 0.97:
                mix = mix * (0.97 / peak)
            audio.encode_audio(mix, orig_path, fmt="mp3")
            audio.encode_audio(inst, inst_path, fmt="wav")
            audio.encode_audio(voc, voc_path, fmt="wav")
            cached = {
                "slug": slug,
                "duration": round(duration, 2),
                "wave": audio.waveform(inst * 0.9 + voc * 0.9),
                "inst_wave": audio.waveform(inst),
                "vocal_wave": audio.waveform(voc),
                "lyrics": _lyrics_for_spec(spec),
            }
            manifest[slug] = cached
        cached["title"] = spec["title"]
        cached["artist"] = spec["artist"]
        cached["bpm"] = spec["bpm"]
        cached["cover_seed"] = spec["cover_seed"]
        cached["original_path"] = str(orig_path)
        cached["instrumental_path"] = str(inst_path)
        cached["vocals_path"] = str(voc_path)
        records.append(cached)
    manifest_path.write_text(json.dumps(manifest, indent=2))
    return records
