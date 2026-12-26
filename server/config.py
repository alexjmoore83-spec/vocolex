"""Paths and engine configuration for the Vocolex backend."""
from __future__ import annotations

import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER_DIR = ROOT / "server"
DATA_DIR = Path(os.environ["VOCELEX_DATA_DIR"]) if os.environ.get("VOCELEX_DATA_DIR") else ROOT / "data"
TRACKS_DIR = DATA_DIR / "tracks"
VOICES_DIR = DATA_DIR / "voices"
MIXES_DIR = DATA_DIR / "mixes"
TMP_DIR = DATA_DIR / "tmp"
DEMO_DIR = DATA_DIR / "demo"
DB_PATH = DATA_DIR / "vocolex.db"

WEB_DIST = Path(os.environ["VOCELEX_WEB_DIST"]) if os.environ.get("VOCELEX_WEB_DIST") else ROOT / "web" / "dist"
VENV_PY = (
    ROOT / ".venv" / "bin" / "python"
    if (ROOT / ".venv" / "bin" / "python").exists()
    else ROOT / "venv" / "bin" / "python"
)
VOICE_PY = ROOT / "voice-engine" / ".venv" / "bin" / "python"
VOICE_ENGINE_DIR = ROOT / "voice-engine"
VOICE_HF_HOME = VOICE_ENGINE_DIR / "hf_home"

FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
FFPROBE = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"

DEMUCS_MODEL = "htdemucs"
LRCLIB_BASE = "https://lrclib.net/api"

MAX_UPLOAD_MB = 60
ALLOWED_AUDIO_EXT = {".mp3", ".wav", ".flac", ".ogg", ".oga", ".m4a", ".aac", ".opus", ".webm", ".aiff", ".aif", ".wma"}
ALLOWED_RECORDING_EXT = ALLOWED_AUDIO_EXT | {".mp4", ".mkv", ".mov"}

APP_NAME = "Vocolex"
APP_VERSION = "1.0.0"

for _p in (DATA_DIR, TRACKS_DIR, VOICES_DIR, MIXES_DIR, TMP_DIR, DEMO_DIR):
    _p.mkdir(parents=True, exist_ok=True)


def track_dir(track_id: str) -> Path:
    p = TRACKS_DIR / track_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def voice_dir(voice_id: str) -> Path:
    p = VOICES_DIR / voice_id
    p.mkdir(parents=True, exist_ok=True)
    return p
