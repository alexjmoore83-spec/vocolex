#!/usr/bin/env python3
"""Vocolex's Seed-VC singing-voice-conversion runner.

Runs inside voice-engine/.venv (Python 3.12, torch 2.5 + transformers 4.46).
It is an adapted, MPS-safe version of Seed-VC's inference.py (MIT license,
https://github.com/Plachtaa/seed-vc) with progress markers for the Vocolex backend.
"""
from __future__ import annotations

import argparse
import math
import os
import sys
import time
import warnings
from pathlib import Path

warnings.simplefilter("ignore")

# Keep model downloads inside our project and make sure relative package resources resolve.
HERE = Path(__file__).resolve().parent
os.chdir(HERE)
os.environ.setdefault("HF_HOME", str(HERE / "hf_home"))
os.environ.setdefault("HF_HUB_CACHE", str(HERE / "hf_home" / "hub"))
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")


def progress(pct: float, stage: str) -> None:
    print(f"PROGRESS:{int(max(0, min(100, pct)))}:{stage}", flush=True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True)
    parser.add_argument("--target", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--steps", type=int, default=30)
    parser.add_argument("--cfg", type=float, default=0.7)
    parser.add_argument("--semitones", type=int, default=0)
    parser.add_argument("--fp16", type=int, default=1)
    parser.add_argument("--max-source-seconds", type=float, default=420.0)
    args = parser.parse_args()

    progress(3, "Waking up the voice engine…")
    import numpy as np
    import soundfile as sf
    import torch
    import torchaudio
    import librosa
    from types import SimpleNamespace

    import seed_vc.inference as sv
    import seed_vc.modules.flow_matching as fm

    requested_device = os.environ.get("SEEDVC_DEVICE", "").strip().lower()
    if requested_device in ("cpu", "mps", "cuda"):
        sv.device = torch.device(requested_device)
    device = sv.device
    fp16 = bool(args.fp16) and device.type in ("mps", "cuda")
    sv.fp16 = fp16

    progress(6, "Loading the voice model (first run downloads it)…")
    load_args = SimpleNamespace(checkpoint=None, config=None, f0_condition=True, fp16=fp16)
    model, semantic_fn, f0_fn, vocoder_fn, campplus_model, mel_fn, mel_fn_args = sv.load_models(load_args)
    # The BigVGAN vocoder hits an unsupported >65536-channel op on MPS, so it always runs on CPU.
    if device.type == "mps":
        vocoder_fn = vocoder_fn.to("cpu")
    sr = int(mel_fn_args["sampling_rate"] if not load_args.f0_condition else 44100)
    hop_length = 512

    progress(14, "Listening to the lead vocal and your voice sample…")
    source_audio, _ = librosa.load(args.source, sr=sr, mono=True)
    ref_audio, _ = librosa.load(args.target, sr=sr, mono=True)
    max_src = int(args.max_source_seconds * sr)
    source_audio = source_audio[:max_src]
    src_len = len(source_audio)
    if src_len < sr:
        raise RuntimeError("The isolated vocal is too short to sing with.")
    # Seed-VC works best with a 6–25 second reference; 15 s keeps a healthy generation window.
    ref_audio = ref_audio[: sr * 15]
    if len(ref_audio) < sr:
        raise RuntimeError("The voice sample is too short — try at least 5 seconds.")

    source_t = torch.tensor(source_audio).unsqueeze(0).float().to(device)
    ref_t = torch.tensor(ref_audio).unsqueeze(0).float().to(device)

    max_context_window = sr // hop_length * 30
    overlap_frame_len = 16
    overlap_wave_len = overlap_frame_len * hop_length
    total_frames = int(np.ceil(src_len / sr * sr / hop_length)) + 1

    def to_numpy_f0(x) -> np.ndarray:
        if isinstance(x, torch.Tensor):
            return x.detach().to("cpu", dtype=torch.float32).numpy()
        return np.asarray(x, dtype=np.float32)

    progress(18, "Reading the melody of the original vocal…")
    converted_waves_16k = torchaudio.functional.resample(source_t, sr, 16000)
    with torch.no_grad():
        if converted_waves_16k.size(-1) <= 16000 * 30:
            S_alt = semantic_fn(converted_waves_16k)
        else:
            S_alt_list = []
            buffer = None
            traversed_time = 0
            while traversed_time < converted_waves_16k.size(-1):
                if buffer is None:
                    chunk = converted_waves_16k[:, traversed_time: traversed_time + 16000 * 30]
                else:
                    chunk = torch.cat(
                        [buffer, converted_waves_16k[:, traversed_time: traversed_time + 16000 * (30 - 5)]], dim=-1
                    )
                S_alt = semantic_fn(chunk)
                if traversed_time == 0:
                    S_alt_list.append(S_alt)
                else:
                    S_alt_list.append(S_alt[:, 50 * 5:])
                buffer = chunk[:, -16000 * 5:]
                traversed_time += 30 * 16000 if traversed_time == 0 else chunk.size(-1) - 16000 * 5
            S_alt = torch.cat(S_alt_list, dim=1)

        progress(24, "Learning the timbre of your voice sample…")
        ori_waves_16k = torchaudio.functional.resample(ref_t, sr, 16000)
        S_ori = semantic_fn(ori_waves_16k)

        mel = mel_fn(source_t.to(device).float())
        mel2 = mel_fn(ref_t.to(device).float())
        target_lengths = torch.LongTensor([int(mel.size(2))]).to(mel.device)
        target2_lengths = torch.LongTensor([mel2.size(2)]).to(mel2.device)

        feat2 = torchaudio.compliance.kaldi.fbank(
            ori_waves_16k, num_mel_bins=80, dither=0, sample_frequency=16000
        )
        feat2 = feat2 - feat2.mean(dim=0, keepdim=True)
        style2 = campplus_model(feat2.unsqueeze(0))

        progress(30, "Tracing the pitch of every note…")
        F0_ori = torch.from_numpy(to_numpy_f0(f0_fn(ori_waves_16k[0], thred=0.03))).to(device)[None]
        F0_alt = torch.from_numpy(to_numpy_f0(f0_fn(converted_waves_16k[0], thred=0.03))).to(device)[None]

        log_f0_alt = torch.log(F0_alt + 1e-5)
        shifted_f0_alt = log_f0_alt.clone()
        if args.semitones != 0:
            factor = 2 ** (args.semitones / 12)
            shifted_f0_alt[F0_alt > 1] = log_f0_alt[F0_alt > 1] + float(np.log(factor))
        shifted_f0_alt = torch.exp(shifted_f0_alt)

        progress(34, "Rehearsing in your voice…")
        cond, _, codes, commitment_loss, codebook_loss = model.length_regulator(
            S_alt, ylens=target_lengths, n_quantizers=3, f0=shifted_f0_alt
        )
        prompt_condition, _, codes, commitment_loss, codebook_loss = model.length_regulator(
            S_ori, ylens=target2_lengths, n_quantizers=3, f0=F0_ori
        )

        max_source_window = max(1, max_context_window - mel2.size(2))
        processed_frames = 0
        generated_wave_chunks = []
        previous_chunk = None
        diffusion_steps = max(4, int(args.steps))
        inference_cfg_rate = float(args.cfg)
        total = max(1, int(cond.size(1)))
        step_ctx = {"chunk": 1, "chunks": 1, "total_chunks": 1}

        def tracking_tqdm(iterable=None, *tqdm_args, **tqdm_kwargs):
            # Replaces tqdm inside the flow-matching sampler so the app gets per-step progress.
            items = list(iterable) if iterable is not None else []
            n = max(1, len(items))
            for i, item in enumerate(items):
                yield item
                overall = ((step_ctx["chunk"] - 1) + (i + 1) / n) / max(1, step_ctx["total_chunks"])
                progress(38 + overall * 46, f"Singing it in your voice — phrase {step_ctx['chunk']} of {step_ctx['total_chunks']}…")

        fm.tqdm = tracking_tqdm
        approx_chunks = max(1, 1 + math.ceil(max(0, int(cond.size(1)) - max_source_window) / max(1, max_source_window - overlap_frame_len)))
        step_ctx["total_chunks"] = approx_chunks
        chunk_i = 0
        while processed_frames < cond.size(1):
            chunk_i += 1
            step_ctx["chunk"] = min(chunk_i, approx_chunks)
            step_ctx["chunks"] = approx_chunks
            chunk_cond = cond[:, processed_frames: processed_frames + max_source_window]
            is_last_chunk = processed_frames + max_source_window >= cond.size(1)
            cat_condition = torch.cat([prompt_condition, chunk_cond], dim=1)
            progress(38 + ((chunk_i - 1) / approx_chunks) * 46, f"Singing it in your voice — phrase {chunk_i} of {approx_chunks}…")
            with torch.autocast(device_type=device.type, dtype=torch.float16 if fp16 else torch.float32):
                vc_target = model.cfm.inference(
                    cat_condition,
                    torch.LongTensor([cat_condition.size(1)]).to(mel2.device),
                    mel2,
                    style2,
                    None,
                    diffusion_steps,
                    inference_cfg_rate=inference_cfg_rate,
                )
                vc_target = vc_target[:, :, mel2.size(-1):]
            vc_wave = vocoder_fn(vc_target.float().cpu()).squeeze()
            vc_wave = vc_wave[None, :].float()
            if processed_frames == 0:
                if is_last_chunk:
                    generated_wave_chunks.append(vc_wave[0].cpu().numpy())
                    break
                generated_wave_chunks.append(vc_wave[0, :-overlap_wave_len].cpu().numpy())
                previous_chunk = vc_wave[0, -overlap_wave_len:]
                processed_frames += vc_target.size(2) - overlap_frame_len
            elif is_last_chunk:
                generated_wave_chunks.append(
                    sv.crossfade(previous_chunk.cpu().numpy(), vc_wave[0].cpu().numpy(), overlap_wave_len)
                )
                processed_frames += vc_target.size(2) - overlap_frame_len
                break
            else:
                generated_wave_chunks.append(
                    sv.crossfade(previous_chunk.cpu().numpy(), vc_wave[0, :-overlap_wave_len].cpu().numpy(), overlap_wave_len)
                )
                previous_chunk = vc_wave[0, -overlap_wave_len:]
                processed_frames += vc_target.size(2) - overlap_frame_len

    progress(90, "Polishing the final vocal…")
    out = np.concatenate(generated_wave_chunks).astype(np.float32)
    # Match the guide length exactly so the vocal sits back on the beat when mixed.
    if out.size < src_len:
        out = np.pad(out, (0, src_len - out.size))
    out = out[:src_len]
    peak = float(np.max(np.abs(out))) or 1.0
    if peak > 0.97:
        out = out * (0.97 / peak)
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), out, sr, subtype="PCM_16")
    progress(96, "Your voice is ready to mix…")
    print("DONE", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"ERROR:{type(exc).__name__}: {exc}", flush=True)
        sys.exit(1)
