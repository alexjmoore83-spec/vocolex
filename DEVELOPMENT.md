# Vocolex Development Guide

## Project Structure

```
~/Vocolex/
├── web/                          # React SPA frontend
│   ├── src/
│   │   ├── pages/               # Page components
│   │   ├── components/          # Reusable components
│   │   ├── styles/              # CSS
│   │   ├── api.ts               # HTTP client
│   │   ├── types.ts             # TypeScript interfaces
│   │   └── main.tsx
│   ├── public/                  # Static assets
│   └── package.json
├── server/                       # FastAPI backend
│   ├── main.py                  # API endpoints, server config
│   ├── studio.py                # Audio processing (remix, clarity, key shift)
│   ├── voice.py                 # Voice conversion pipeline
│   ├── db.py                    # Database layer (SQLite)
│   ├── config.py                # Settings and paths
│   └── requirements.txt
├── voice-engine/                # Seed-VC voice conversion
│   ├── run_seedvc.py            # Seed-VC runner
│   └── checkpoints/             # Model files (2.3 GB)
├── electron/                     # Electron app wrapper
│   ├── main.ts                  # App lifecycle, server launcher
│   ├── preload.ts               # Context bridge
│   └── entitlements.mac.plist   # Code signing config
├── data/                         # Application data
│   ├── db.sqlite3               # SQLite database
│   ├── tracks/                  # Imported songs and stems
│   ├── voices/                  # Uploaded voice samples
│   └── mixes/                   # Mixed audio outputs
├── .venv/                        # Python environment
├── icon-*.png                    # App icons (512px, 256px, 128px, 1024px)
├── package.json                  # Root npm config
├── tsconfig.electron.json        # Electron TypeScript config
├── build-mac-app.sh             # DMG builder script
├── start-dev.sh                 # Development launcher
└── README.md
```

## Development Workflow

### 1. Run from Terminal (fastest for development)

```bash
cd ~/Vocolex
./start.sh
```

This:
- Starts the FastAPI server on `127.0.0.1:8787`
- Opens http://127.0.0.1:8787 in your browser
- Reloads on file changes
- Press `Ctrl+C` to stop

### 2. Run Electron App (development mode)

```bash
npm run build:web   # Build React frontend
npm run build:electron  # Compile Electron TypeScript
npm run dev         # Launch Electron with dev tools
```

Or use the convenience script:
```bash
./start-dev.sh
```

### 3. Build macOS App (.app bundle / zip)

```bash
./build-mac-app.sh
# or manually:
npm run dist:mac
```

Creates: `dist/mac-arm64/Vocolex.app` (bundle) — zip it with:
```bash
ditto -c -k --sequesterRsrc --keepParent dist/mac-arm64/Vocolex.app dist/Vocolex-x.y.z-arm64-mac.zip
```

## Key Technologies

| Layer | Stack |
|-------|-------|
| Frontend | React 18 + TypeScript + Vite |
| Backend | FastAPI + SQLite |
| Audio | ffmpeg, librosa, scipy, numpy |
| Voice AI | Seed-VC (runs locally) |
| App Shell | Electron (macOS bundle) |

## Important Paths

- **Frontend dev**: `http://127.0.0.1:5173` (Vite dev server)
- **Frontend prod**: `http://127.0.0.1:8787` (served by FastAPI)
- **Backend API**: `http://127.0.0.1:8787/api`
- **Database**: `data/db.sqlite3`
- **Seed-VC model**: `voice-engine/checkpoints/`

## Common Tasks

### Add a new API endpoint

1. Edit `server/main.py` → add route
2. Add TypeScript interface in `web/src/types.ts`
3. Add client function in `web/src/api.ts`
4. Use in React component

### Modify audio processing

- **Key shift / pitch**: `server/studio.py::pitch_shift()`
- **Clarity boost**: `server/studio.py::clarity_curve()` and `apply_clarity()`
- **Natural dynamics**: `server/studio.py::compress_natural()`

### Update UI styling

- Global styles: `web/src/styles.css` (uses CSS variables for theming)
- Page styles: `web/src/styles-pages.css`
- Component styles: inline `className` with `.css` files
- Dark mode: Edit `@media (prefers-color-scheme: dark)` section

### Debug the server

```bash
# Check server logs
tail -f /tmp/vocolex-server.log

# Check running processes
ps aux | grep uvicorn

# Stop server manually
kill $(cat /tmp/vocolex-server.pid)
```

## Building & Distribution

### Local Testing
```bash
npm run pack   # Build app without signing
npx electron .  # Run locally
```

### Production Build
```bash
npm run dist:mac   # Packages the .app bundle
```

Output: `dist/mac-arm64/Vocolex.app` (ready to zip & upload)

### Code Signing (macOS)
Currently configured for development (unsigned). For distribution:
1. Get Apple Developer cert
2. Set `CSC_IDENTITY_AUTO_DISCOVERY=false` env var
3. Configure signing in `electron/entitlements.mac.plist`
4. Run `npm run dist:mac`

## Performance Tips

- **Seed-VC**: Takes 7–60 seconds per voice (cached for reuse)
- **Remix**: 30s–2 min (re-renders mix without re-running Seed-VC)
- **FFmpeg**: Stems separate takes ~5–30 seconds depending on song length
- **LRCLib**: Lyric lookups cached to avoid repeated network calls

## Debugging

### Browser DevTools
- In web mode: Open `http://127.0.0.1:8787` → Press F12
- In Electron: DevTools auto-open in development mode

### Python Debugging
```python
# In server code
import sys
print("Debug message", file=sys.stderr)  # Shows in Electron console
```

### Network Inspection
- Check Safari Develop menu (enable first in Preferences → Advanced)
- Or use browser DevTools Network tab

## Notes

- **Microphone**: Only works on `127.0.0.1` or HTTPS (browser security)
- **Data**: All stays local in `data/` folder
- **Models**: Seed-VC downloads ~2.3 GB on first run
- **Performance**: Optimized for M1/M2 Macs; older Macs may be slower

## Resources

- [Vite Docs](https://vitejs.dev)
- [React Docs](https://react.dev)
- [FastAPI Docs](https://fastapi.tiangolo.com)
- [Electron Docs](https://www.electronjs.org/docs)
- [Seed-VC GitHub](https://github.com/augmxnt/seedvc)
