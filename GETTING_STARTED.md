# Getting Started with Vocolex

## Installation

### From the macOS app (easiest)

1. Download the latest `Vocolex-*-arm64-mac.zip` from [Releases](https://github.com/alexjmoore83-spec/vocolex/releases)
2. Unzip the file (double-click it in Finder)
3. Drag **Vocolex.app** to the **Applications** folder
4. Open **Applications** → **Vocolex** → double-click to launch

> **First launch takes ~10 seconds** while the backend server starts.

### From Terminal (developers)

```bash
cd ~/Vocolex
./start.sh
```

Then open `http://127.0.0.1:8787` in your browser.

---

## First Time Setup

### 1. Demo Songs
Vocolex comes with **three demo songs** to try every feature:
- **Midnight Bloom** — Uplifting indie pop
- **Sugar Static** — Synth-pop with strong vocals
- **Golden Hour** — Warm acoustic arrangement

No import needed — just click **Library** → pick a song → **Record** or **Mix**.

### 2. Create Your Voice

1. Go to **Voice Lab**
2. Click **New Voice** (requires microphone access)
3. Sing 30–60 seconds of a familiar song (e.g., "Happy Birthday")
   - **Tip:** Sing clearly, not too quietly or loudly
   - Use headphones so the microphone doesn't pick up playback
4. Click **Create Voice**
5. Wait 7–60 seconds (Seed-VC processes your voice)
6. Your voice is ready to use!

### 3. Mix a Song

1. Go to **Studio** or **My Mixes**
2. Pick a demo song
3. Click **New Mix**
4. Select your voice from **Voice Lab**
5. Wait for processing (~1–2 minutes)
6. Use the remix controls:
   - **Voice**: Vocal volume (-18 to +18 dB)
   - **Music**: Instrumental volume (-12 to +6 dB)
   - **Key**: Shift pitch up/down (±7 semitones)
   - **Clarity**: Enhance high frequencies (0–100%)
   - **Natural**: Level dynamics (0–100%)
7. Click **Apply changes** → audio updates instantly!

### 4. Sing Karaoke

1. Go to **Studio**
2. Pick a song → **Play with lyrics**
3. Wait for synced lyrics to load
4. Click the microphone icon → **Start recording**
5. Sing along
6. **Stop** when done → preview your take
7. Save to **My Mixes** or discard

---

## Common Questions

### "Where does my audio go?"
Everything stays on **this Mac** in the `data/` folder. No cloud uploads, no accounts needed.

### "Can I export my mix?"
Yes! Go to **My Mixes** → find your mix → **Download** button.
Formats: MP3 (small file) or WAV (high quality).

### "How long can a song be?"
Up to **7 minutes** per song. Longer files will be truncated.

### "Can I upload my own song?"
Yes! Go to **Library** → **+ Import** → drag an MP3 or WAV file.
Max file size: **60 MB**.
Processing takes ~30 seconds to separate vocals and stems.

### "My voice sounds robotic / weird"
Try these tips:
- Sing **clearly and confidently** when creating your voice sample
- Pick a **song you know well** (muscle memory helps)
- Use **good microphone** quality (avoid phone mics)
- Avoid **background noise** (quiet room is best)

### "How much disk space does this need?"
- Base app: ~500 MB
- Seed-VC models: ~2.3 GB
- Each imported song: ~20–50 MB (depends on quality)
- Each voice sample: ~5 MB
- Each mix: ~5–20 MB

**Recommended: 20 GB free space**

### "Can I use this on Windows / Linux?"
Not yet. The backend is cross-platform, but the Electron app wrapper is macOS-only.
Want to help port it? See `DEVELOPMENT.md` → contribute!

---

## Tips & Tricks

### Best Results
- **Voice sample:** Sing a favorite song slowly and clearly
- **Remix clarity:** Try 40–60% for natural sounding results
- **Key shift:** Most songs sound good ±3 to ±5 semitones
- **Vocal level:** Start at 0 dB, adjust up if too quiet or down if too loud

### Keyboard Shortcuts
- **Space:** Play / pause
- **Cmd + \\ :** Dark mode toggle (in sidebar)
- **Cmd + Q:** Quit app

### Microphone Issues
- **"No microphone found"** → Go to System Settings → Privacy → Microphone → enable Vocolex
- **Background noise** → Click Settings → test mic levels
- **Too quiet** → Move microphone closer, sing louder

---

## Need Help?

- **Report a bug:** See `FEEDBACK.md`
- **Source code:** `README.md` → Contributing section
- **Credits:** See `README.md` → Acknowledgments

---

**Happy singing! 🎤✨**

Made by Alex @ 2026