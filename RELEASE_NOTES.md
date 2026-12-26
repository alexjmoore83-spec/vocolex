# Vocolex 1.2 — Release Notes

**By Alex @ 2026** | Vocolex: Your voice, but make it magic.

---

## 🎉 What's New in 1.2

### Bug fixes
- **My Mixes could appear empty** after a finished "My Voice" job — mix settings were
  saved double-encoded, which crashed the API. Fixed at the source and the parser is
  hardened so it can't happen again.
- **Unreadable notifications in dark mode** — toasts now use high-contrast white text.
- **Unreadable Studio activity popover** in dark mode — the header now has a proper dark,
  high-contrast style.

### Still from 1.0
- ✅ **On-device AI Voice Studio** — Seed-VC voice conversion, fully local
- ✅ **Karaoke with Synced Lyrics** — LRCLIB integration, record your takes
- ✅ **Vocal Separation** — Demucs + Fast Source Separation
- ✅ **Mix Studio** — Instant remix controls for voice/music gain, key shift, clarity, dynamics
- ✅ **Dark Mode** — Full theme toggle with system preference support
- ✅ **Standalone macOS App** — Zero terminal overhead, single-click launch
- ✅ **Multi-voice Support** — Create and manage multiple voice samples
- ✅ **Real-time Export** — MP3 and WAV formats, instant download

### Studio Remix Controls
- 🎚️ **Voice Level** — Adjust vocal volume (-18 to +18 dB)
- 🎚️ **Music Level** — Adjust instrumental volume (-12 to +6 dB)
- 🎵 **Key Shift** — Transpose pitch ±7 semitones (preserves duration)
- ✨ **Clarity** — Brightness restore with high-frequency EQ (0–100%)
- 🌊 **Natural** — Dynamics leveling for consistent vocal tone (0–100%)

All controls apply instantly — no need to re-run Seed-VC conversion!

### Auto-Reload & Play
After remixing, the audio updates in the UI without page refresh and plays automatically.
Cache-busting timestamp ensures fresh audio files every time.

---

## 📦 System Requirements

- **macOS 11+** (Big Sur or later)
- **Apple Silicon Mac** (M1, M2, M3, etc.) — Intel support coming in 2.0
- **20 GB free disk space** (for Seed-VC models + data)
- **Internet connection** (one-time model download, then fully offline)

---

## 🚀 Getting Started

### Installation

1. Download `Vocolex-1.2.0-arm64-mac.zip` from [Releases](https://github.com/alexjmoore83-spec/vocolex/releases)
2. Unzip → drag **Vocolex.app** to **Applications**
3. Launch from Applications folder
4. Wait ~10 seconds for backend to start
5. Enjoy! 🎤

> **Note:** the Seed-VC voice model (~2.3 GB) is not bundled in the download — it is
> downloaded automatically on your first "My Voice" run. This keeps the file under
> GitHub's 2 GiB per-file limit.

### First Mix

1. **Voice Lab** → **New Voice** → sing 30–60 seconds → **Create Voice**
2. **Library** → pick a song → **New Mix** → select your voice → **Create Mix**
3. Wait 1–2 minutes for processing
4. Use the remix sliders → **Apply changes** → audio updates & plays instantly
5. Download as MP3 or WAV

---

## 🎨 Visual Design

- Primary gradient: Pink `#FF5CA8` → Purple `#B06BFF` → Cyan `#4EC3FF` → Mint `#53E5C4`
- Light mode: blush background `#FFF7FB`, ink `#3B2347`
- Dark mode: deep purple `#0F0A14`, soft lavender text `#F5E8FF`

---

## 🔐 Privacy & Security

- **100% Local** — All audio processing on this Mac only
- **No Accounts** — Zero login, no cloud upload
- **No Telemetry** — Your data stays yours
- **Network Calls** — Only lyrics (LRCLIB) and one-time model downloads (Hugging Face)

---

## ⚙️ Tech Stack

| Component | Technology |
|-----------|------------|
| Frontend | React 18 + TypeScript + Vite |
| Backend | FastAPI + SQLite |
| Audio | ffmpeg, librosa, scipy, numpy |
| Vocal Separation | Demucs v4 + Fast Source Separation |
| Voice Conversion | Seed-VC (local ML model) |
| App Shell | Electron (macOS) |

---

## 📊 Performance

- **Voice Creation** — 7–60 seconds (Seed-VC)
- **Voice Remix** — 30 seconds–2 minutes (re-renders mix without re-converting)
- **Key Shift** — duration preserved (ffmpeg asetrate + atempo)
- **Stem Separation** — ~5–30 seconds per song

---

## 🎵 Supported Formats

- **Import** — MP3, WAV, FLAC, OGG (max 60 MB, 7 min cap)
- **Export** — MP3 (compressed) and WAV (lossless)
- **Voice Sample** — recorded from mic or uploaded

---

## 🐛 Known Limitations

- **Apple Silicon only** — Intel Macs not yet supported
- **Song Length** — 7 minutes max per file
- **Seed-VC Speed** — voice conversion takes 7–60 seconds (on-device, no cloud)
- **Warm-up** — first "My Voice" run downloads the ~2.3 GB model

---

## 🙏 Acknowledgments

- **Seed-VC** — voice conversion
- **Demucs** — stem separation
- **librosa / numpy / scipy / ffmpeg** — audio processing
- **FastAPI / React / Electron** — app stack
- **LRCLIB** — lyrics database
- **Voxril** and **singing-voice-studio** — architecture & UI inspiration (credited in README)

---

**Made with ❤️ by Alex @ 2026**

*Vocolex: Your voice, but make it magic.* ✨🎤