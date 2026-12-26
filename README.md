# Vocolex ✦ Your voice, but make it magic.

**By Alex @ 2026**

A local AI karaoke & voice studio for macOS. Import a song, sing along with synced lyrics, strip the
original singer out, record your own take, drop in a voice memo from your phone, or let AI re-sing the
whole track in a voice you choose — all inside a beautiful, multicolour gradient interface.

Everything runs **on this Mac**. No accounts, no cloud uploads, no telemetry. The only network calls
are lyric lookups on [LRCLIB](https://lrclib.net) (when you ask for lyrics) and one-time model
downloads from Hugging Face.

✨ **Studio Remix** lets you instantly re-balance any AI voice mix — vocal/music levels, **key shift**
(±7 semitones, duration-preserving), **clarity** brightness restore and **natural** dynamics —
and the audio updates in the UI and plays automatically. Ships with a beautiful multicolour icon,
a full **dark mode**, and a standalone macOS app.

![Vocolex Studio](docs/screenshots/studio.png)

| Library | Voice Lab | Dark mode |
| --- | --- | --- |
| ![Library](docs/screenshots/library.png) | ![Voice Lab](docs/screenshots/voice-lab.png) | ![Dark mode](docs/screenshots/studio-dark.png) |

---

## Quick start

### macOS app (recommended — Apple Silicon)
Grab the latest **`Vocolex-1.0.0-arm64.dmg`** from **[Releases](https://github.com/alexjmoore83-spec/vocolex/releases)**,
open it, drag `Vocolex.app` to **Applications**, then launch. The app starts the backend
server automatically — no terminal needed.

### From the terminal (development)
```bash
cd /Users/alexmoore/Vocolex
./start.sh
```

`start.sh` starts the local server on <http://127.0.0.1:8787> and opens it in your browser
(`Ctrl-C` in the terminal stops it). If the server is already running it simply opens the tab.

> **Use `http://127.0.0.1:8787`, not your LAN IP.** Browsers only grant microphone access to
> `localhost` / `127.0.0.1` or HTTPS, so karaoke recording and voice sampling need the loopback address.

Both Python environments (`.venv` for the app, `voice-engine/.venv` for Seed-VC) and the Seed-VC
model files (≈2.3 GB in `voice-engine/checkpoints/`) are already installed and cached on this Mac.

### First-run notes

- **Demo songs.** On a fresh data folder Vocolex synthesises three original demo tracks
  (“Midnight Bloom”, “Sugar Static”, “Golden Hour”) with stems and synced lyrics, so every feature
  works before you import anything. They are generated from scratch with numpy/scipy — no third-party
  audio — and cached in `data/demo/`.
- **Demucs** downloads its `htdemucs` weights the first time you remove vocals from an imported song
  (already cached here).
- **Seed-VC** loads its model on the first “My Voice” run (already cached here; on a new machine the
  first run downloads ≈2.3 GB).

---

## What it does

### 1. Import songs & get synced lyrics
- Drag & drop or pick **MP3, WAV, FLAC, OGG, M4A, AAC** files up to **60 MB** each.
  Titles and artists are read from names like `Artist - Title.mp3`.
- Lyrics come from **LRCLIB** (synced LRC when available), or you can **paste your own** plain text /
  LRC / timestamped lines, or edit line by line. Plain text is auto-spaced onto the timeline.
- The Studio plays the song with a waveform scrubber, big lyric stage, original / instrumental /
  acapella switch, and a full-screen **Karaoke mode** with a 3-2-1 countdown.

### 2. Remove the singer's voice (vocal removal)
- **Demucs `htdemucs`** two-stem separation (vocals + instrumental) runs on Apple Silicon (MPS, with
  an automatic CPU retry) in a background job — you can keep browsing while it cooks.
- If Demucs isn't installed or fails, Vocolex falls back to a **Quick DSP** filter (centre-channel
  removal). Results are clearly badged as `AI stems` vs `Quick stems`, and you can re-run with AI stems
  at any time. DSP is fast and fine for a quick karaoke track, but it leaves artefacts and removes
  centre-panned instruments too.
- Demo songs ship with pre-built reference stems (`studio-reference`), not Demucs output.

### 3. Record karaoke over the instrumental
- Pick any song → **Record** tab → *Start karaoke take*. After a 3-2-1 countdown the instrumental
  plays from the top while your mic is recorded, with a live level meter and optional voice/music gain.
- Stopping early **or** finishing the song gives you an auto-mixed take (your vocal over the
  instrumental) saved to **My Mixes**, with MP3/WAV downloads and a *Vocal only* preview.
- Use headphones so the instrumental doesn't bleed into your microphone.

### 4. Import a recorded take & auto-align it
- **Mix** tab lets you drop in a voice memo recorded elsewhere (WAV, MP3, M4A, OGG, FLAC, WEBM up to
  80 MB).
- Vocolex cross-correlates the energy envelope of your take against the original lead vocal and
  automatically shifts it onto the beat (searches offsets up to ±15 s; applied only when the envelope
  match confidence is ≥ 0.25). The result card shows how far it moved and the match percentage.
  Turn auto-align off to set the timing offset by hand (±8 s), and use the voice/music gain sliders
  to balance the mix.
- Best results when the take covers the same song and starts within a few seconds of the original.
  A take of a totally different song simply won't align (low confidence → left unshifted).

### 5. “My Voice” — AI sings it in a voice you choose
- **Voice Lab** (or the Voice tab → *Record or upload*) creates a voice profile from an 8–15 second
  clean sample: record up to 25 s in the browser or upload a voice memo; Vocolex trims silence and
  caps it at 20 s.
- In Studio → **My Voice**, pick a profile, adjust likeness, detail (12 / 20 / 30 steps) and gains.
  Seed-VC performs **zero-shot singing voice conversion** of the lead vocal and mixes it over the
  instrumental. The converted vocal is automatically brought back to the original singer's loudness
  (Seed-VC returns peak-normalised audio), so the **Voice 0 dB** default keeps the song's original
  vocal/instrumental balance — the Voice slider is a boost or cut relative to the singer replaced.
  The result lands in My Mixes with MP3/WAV + vocal-only preview.
- An honest time estimate is shown before you start and the job runs in the background with live
  progress in the panel and the activity bell.
- A consent checkbox is required: only use your own voice or one you have explicit permission to use.
- **Honest limits:** this is zero-shot conversion, not a trained clone — likeness is approximate and
  depends heavily on the sample (clean, dry, 10–15 s of singing works best). My Voice currently
  handles songs up to **7:00** and is CPU/GPU-heavy (see speed below).
- **Lite timbre match fallback:** if Seed-VC is unavailable or errors, Vocolex falls back to
  EQ-matching the *original* vocal toward your sample's tone. It is labelled `Lite timbre match` with
  a warning in My Mixes — it is **not** voice cloning, just tone shaping.

### 6. My Mixes
Every finished take — karaoke, imported & aligned, AI voice or studio mix — is stored locally with
cover art, badges, alignment info, waveform preview, MP3/WAV downloads, vocal-only preview and delete.

Plus: library search, cover art, activity popover, toasts, responsive layout (desktop sidebar,
mobile bottom nav).

---

## Speed expectations (measured on this Mac)

| Job | What was measured |
| --- | --- |
| Vocal removal (Demucs, Apple Silicon) | tested: a 3:54 song finished in ≈1 min on this Mac (incl. upload prep) |
| Karaoke take mixing | a couple of seconds after you stop |
| Imported take + auto-align | a few seconds |
| **My Voice @ 12 steps (Fast)** | **42.6 s song → 293 s (≈4.9 min), i.e. ≈7× song length** |
| **My Voice @ 12 steps, real song** | **3:54 song (removed removed) → 30 min 23 s, i.e. ≈7.8× song length** |
| My Voice @ 20 steps (Balanced) | budget ≈10× song length (e.g. ~40 min for a 4-minute song) |
| My Voice @ 30 steps (Best) | budget ≈14× song length |

The UI estimate uses the measured formula `(2.2 + 0.39 × steps)` minutes per song-minute and shows a
range. Seed-VC runs on-device; there is no faster cloud option in this app. It is real AI singing
voice conversion, but it is slow — start with shorter songs or the Fast setting.

---

## Where things live

```
Vocolex/
├─ start.sh                 launch server + open browser
├─ server/                  FastAPI backend (API, SQLite, audio DSP, jobs, engines)
├─ voice-engine/            Seed-VC runner (run_seedvc.py), its .venv and model cache
├─ web/                     React + TypeScript + Vite frontend (built into web/dist)
├─ data/                    your local library (git-ignored)
│  ├─ vocolex.db            SQLite: tracks, voices, mixes, jobs
│  ├─ demo/                 generated demo songs (originals + stems)
│  ├─ tracks/<track_id>/    uploaded audio, lyrics, stems, AI vocal takes
│  ├─ voices/<voice_id>/    cleaned voice samples
│  └─ mixes/                finished mixes (WAV + MP3 + vocal-only MP3)
└─ docs/screenshots/        README images
```

- **Delete everything / start over:** stop the server, remove `data/` (or just `data/vocolex.db`,
  `data/tracks`, `data/mixes`, `data/voices`), start again — the demo songs are re-seeded.
- **Ports:** app on `127.0.0.1:8787`; Vite dev server (optional, `cd web && npm run dev`) on
  `127.0.0.1:5173` and proxies `/api` to 8787.
- **Frontend rebuild:** `cd web && npm run build` (the FastAPI server serves `web/dist`).

### Architecture

- **Backend:** FastAPI + SQLite + `ffmpeg`/`ffprobe` + numpy/scipy. Long jobs (separation, voice
  conversion, lyric fetch on upload) run in background threads; the frontend polls `/api/jobs` every
  second.
- **Separation:** `server/separation.py` → Demucs `htdemucs` (two stems) or DSP fallback.
- **Voice:** `server/voice.py` → `voice-engine/run_seedvc.py` subprocess with progress markers;
  `timbre_match()` fallback.
- **Mixing / auto-align / lyric parsing:** `server/audio.py`, `server/lyrics.py`.
- **Frontend:** React 18, TypeScript, hand-written CSS with a blush/lilac/mint/peach/sky design
  system, lucide-react icons, local fonts (Fraunces, Plus Jakarta Sans, Caveat — SIL OFL).

---

## Install from scratch (if moving to a new Mac)

Requirements: macOS (Apple Silicon recommended), [Homebrew](https://brew.sh) `ffmpeg`, Python 3.14
framework install, Node 20+, and [uv](https://docs.astral.sh/uv/) for the Python 3.12 voice engine.

```bash
cd Vocolex

# 1. Backend environment (system framework Python 3.14, with site packages available)
python3.14 -m venv --system-site-packages .venv
.venv/bin/python -m pip install -r requirements.txt
#    (if your system Python lacks fastapi/uvicorn/etc., drop --system-site-packages or
#     install requirements.txt into a plain venv — ffmpeg must be on PATH)

# 2. Voice engine environment (Python 3.12, pinned — see voice-engine/requirements.txt)
uv venv --python 3.12 voice-engine/.venv
uv pip install --python voice-engine/.venv/bin/python -r voice-engine/requirements.txt

# 3. Frontend
cd web && npm install && npm run build && cd ..

# 4. Run (models download automatically on first use)
./start.sh
```

Notes:
- Recreating `voice-engine/.venv`: keep the pins in `voice-engine/requirements.txt`; newer
  torch/transformers/numpy versions break Seed-VC 0.4.3.
- On non-Apple-Silicon machines Demucs and Seed-VC run on CPU (much slower); `start.sh` itself is
  plain POSIX shell + curl.
- Windows is untested.

---

## Privacy & consent

- Songs, stems, takes, mixes, voice samples and the database never leave `data/` on this Mac.
- Outbound requests: `lrclib.net` (only when searching/fetching lyrics), `huggingface.co` (first-time
  model downloads), and nothing else.
- Only clone voices you own or have permission to use. The app asks you to confirm this before every
  voice job.

---

## Credits & licences

Vocolex is built with these open-source projects; their licences apply to their own code:

- **[Seed-VC](https://github.com/Plachtaa/seed-vc)** (MIT) — zero-shot singing voice conversion.
  `voice-engine/run_seedvc.py` is an adapted, MPS-safe runner based on Seed-VC's `inference.py`;
  model weights are downloaded from Hugging Face (`Plachta/Seed-VC`, BigVGAN, campplus).
- **[Demucs](https://github.com/facebookresearch/demucs)** (MIT) — music source separation
  (`htdemucs`).
- **[LRCLIB](https://lrclib.net)** — community synced-lyrics API.
- **FastAPI / Starlette**, **React**, **Vite**, **lucide-react**, **numpy/scipy**, **ffmpeg**.
- Fonts bundled in `web/public/fonts/`: *Fraunces*, *Plus Jakarta Sans*, *Caveat* (SIL Open Font
  License 1.1).
- Product inspiration (no code copied): [Voxril](https://github.com/Harrison-Yuan/Voxril)
  (Apache-2.0) and [singing-voice-studio](https://github.com/malihamza/singing-voice-studio)
  (GPL-3.0). Vocolex shares no code with either project, so neither licence applies to this
  codebase.
