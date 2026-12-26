"""Vocolex API — karaoke, vocal removal, mixing and voice conversion."""
from __future__ import annotations

import json
import random
import re
import shutil
import threading
import time
import traceback
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import audio, config, db, lyrics, seed, separation, studio, voice

MEDIA_TYPES = {
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac", ".ogg": "audio/ogg",
    ".oga": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".opus": "audio/ogg",
    ".webm": "audio/webm", ".aiff": "audio/aiff", ".aif": "audio/aiff", ".mp4": "audio/mp4",
    ".mkv": "audio/x-matroska", ".mov": "audio/mp4", ".wma": "audio/x-ms-wma",
}


# ---------------------------------------------------------------------------
# lifespan
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    db.mark_stale_jobs()
    db.prune_jobs()
    seed.seed_if_empty()
    voice.cleanup_job_files()
    studio.backfill_voices()
    studio.upgrade_legacy_mixes()
    print(f"[vocolex] ready · {len(db.list_tracks())} tracks · voice engine: {voice.voice_engine_info()['name']}", flush=True)
    yield


app = FastAPI(title="Vocolex API", version=config.APP_VERSION, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# serializers
# ---------------------------------------------------------------------------

def _j(value: str | None, default: Any = None) -> Any:
    if not value:
        return default
    try:
        parsed = json.loads(value)
    except Exception:
        return default
    # Guard against double-encoded JSON (JSON string inside a JSON string).
    if isinstance(parsed, str):
        try:
            inner = json.loads(parsed)
            if isinstance(inner, (dict, list)):
                return inner
        except Exception:
            pass
    return parsed


def _exists(path: str | None) -> bool:
    return bool(path) and Path(path).exists()


def track_out(t: dict[str, Any]) -> dict[str, Any]:
    tid = t["id"]
    has_inst = _exists(t.get("instrumental_path"))
    has_voc = _exists(t.get("vocals_path"))
    active = db.active_job("separate", tid)
    sep = None
    if active:
        sep = {"job_id": active["id"], "status": active["status"], "progress": active["progress"], "stage": active["stage"]}
    ai_active = db.active_job("ai_voice", tid)
    return {
        "id": tid,
        "title": t["title"],
        "artist": t["artist"],
        "duration": round(float(t.get("duration") or 0), 2),
        "created_at": t["created_at"],
        "lyrics": _j(t.get("lyrics_json"), []) or [],
        "lyrics_synced": bool(t.get("lyrics_synced")),
        "lyrics_source": t.get("lyrics_source"),
        "has_instrumental": has_inst,
        "has_vocals": has_voc,
        "separation_engine": t.get("separation_engine"),
        "separated_at": t.get("separated_at"),
        "separation": sep,
        "ai_job": {"job_id": ai_active["id"], "status": ai_active["status"], "progress": ai_active["progress"], "stage": ai_active["stage"]} if ai_active else None,
        "wave": _j(t.get("wave_json"), []) or [],
        "inst_wave": _j(t.get("inst_wave_json"), []) or [],
        "vocal_wave": _j(t.get("vocal_wave_json"), []) or [],
        "cover_seed": int(t.get("cover_seed") or 0),
        "is_demo": bool(t.get("is_demo")),
        "bpm": t.get("bpm"),
        "original_url": f"/api/tracks/{tid}/audio?variant=original",
        "instrumental_url": f"/api/tracks/{tid}/audio?variant=instrumental" if has_inst else None,
        "vocals_url": f"/api/tracks/{tid}/audio?variant=vocals" if has_voc else None,
    }


def mix_out(m: dict[str, Any]) -> dict[str, Any]:
    mid = m["id"]
    # For cache-busting, use settings update time if available, else creation time
    cache_key = m.get("created_at", "")
    settings = _j(m.get("settings_json"), {}) or {}
    if settings.get("remixed_at"):
        cache_key = settings["remixed_at"]
    return {
        "id": mid,
        "track_id": m.get("track_id"),
        "track_title": m.get("track_title"),
        "artist": m.get("artist"),
        "title": m["title"],
        "kind": m["kind"],
        "duration": round(float(m.get("duration") or 0), 2),
        "created_at": m["created_at"],
        "wave": _j(m.get("wave_json"), []) or [],
        "vocal_wave": _j(m.get("vocal_wave_json"), None),
        "vocal_gain_db": m.get("vocal_gain_db"),
        "inst_gain_db": m.get("inst_gain_db"),
        "offset_ms": m.get("offset_ms"),
        "voice_id": m.get("voice_id"),
        "voice_name": m.get("voice_name"),
        "engine": m.get("engine"),
        "settings": settings,
        "audio_url": f"/api/mixes/{mid}/audio?t={cache_key}",
        "vocal_url": f"/api/mixes/{mid}/vocal?t={cache_key}" if _exists(m.get("vocal_path")) else None,
        "download_url": f"/api/mixes/{mid}/download",
    }


def voice_out(v: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": v["id"],
        "name": v["name"],
        "duration": round(float(v.get("duration") or 0), 2),
        "created_at": v["created_at"],
        "note": v.get("note"),
        "wave": _j(v.get("wave_json"), []) or [],
        "sample_url": f"/api/voices/{v['id']}/audio",
    }


def job_out(j: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": j["id"],
        "type": j["type"],
        "status": j["status"],
        "progress": round(float(j.get("progress") or 0), 1),
        "stage": j.get("stage") or "",
        "track_id": j.get("track_id"),
        "voice_id": j.get("voice_id"),
        "mix_id": j.get("mix_id"),
        "error": j.get("error"),
        "result": _j(j.get("result_json"), None),
        "created_at": j["created_at"],
        "updated_at": j["updated_at"],
    }


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _track_or_404(track_id: str) -> dict[str, Any]:
    t = db.get_track(track_id)
    if not t:
        raise HTTPException(404, "Track not found")
    return t


def _voice_or_404(voice_id: str) -> dict[str, Any]:
    v = db.get_voice(voice_id)
    if not v:
        raise HTTPException(404, "Voice profile not found")
    return v


def _read_upload(file: UploadFile, max_mb: int = config.MAX_UPLOAD_MB) -> bytes:
    limit = max_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    try:
        file.file.seek(0)
    except Exception:
        pass
    while True:
        chunk = file.file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise HTTPException(413, f"File is too large — the limit is {max_mb} MB.")
        chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        raise HTTPException(400, "The uploaded file is empty.")
    return data


def _media_type(path: str | Path) -> str:
    return MEDIA_TYPES.get(Path(path).suffix.lower(), "application/octet-stream")


def _clean_title(text: str, fallback: str = "Untitled") -> str:
    cleaned = re.sub(r"\s+", " ", (text or "").replace("\x00", "")).strip()
    return (cleaned or fallback)[:120]


def _clean_artist(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", (text or "").replace("\x00", "")).strip()
    return (cleaned or "Unknown artist")[:100]


def _parse_filename(filename: str) -> tuple[str, str]:
    stem = Path(filename or "Untitled").stem
    stem = re.sub(r"[_]+", " ", stem).strip()
    if " - " in stem:
        left, right = stem.split(" - ", 1)
        if left.strip() and right.strip():
            return _clean_title(right), _clean_artist(left)
    return _clean_title(stem), "Unknown artist"


def _spawn(fn, *args, **kwargs) -> None:
    """Run a job function in a daemon thread and make sure errors land on the job."""
    job_id = kwargs.pop("_job_id", None) or (args[0] if args else None)

    def runner() -> None:
        try:
            fn(*args, **kwargs)
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            if job_id:
                job = db.get_job(job_id)
                if job and job["status"] not in ("done", "error"):
                    db.update_job(job_id, status="error", stage="Something went wrong", error=str(exc)[:600] or "Unknown error")

    threading.Thread(target=runner, daemon=True, name=f"vocolex-{job_id or 'job'}").start()


# ---------------------------------------------------------------------------
# pydantic bodies
# ---------------------------------------------------------------------------

class SeparateBody(BaseModel):
    engine: str = "demucs"
    force: bool = False


class LyricsBody(BaseModel):
    text: str = Field(default="", max_length=60000)
    source: str | None = "Custom"


class AutoLyricsBody(BaseModel):
    query: str | None = None


class VoiceBody(BaseModel):
    voice_id: str
    steps: int = Field(default=20, ge=8, le=40)
    cfg: float = Field(default=0.7, ge=0.2, le=1.0)
    vocal_gain_db: float = Field(default=0.0, ge=-18.0, le=18.0)
    inst_gain_db: float = Field(default=0.0, ge=-18.0, le=12.0)
    title: str | None = None


class RemixBody(BaseModel):
    vocal_gain_db: float = Field(default=0.0, ge=-18.0, le=18.0)
    inst_gain_db: float = Field(default=0.0, ge=-18.0, le=12.0)
    key_semitones: int = Field(default=0, ge=-7, le=7)
    clarity: int = Field(default=55, ge=0, le=100)
    natural: int = Field(default=35, ge=0, le=100)


# ---------------------------------------------------------------------------
# remix endpoint
# ---------------------------------------------------------------------------


@app.patch("/api/mixes/{mix_id}")
def remix_mix(mix_id: str, body: RemixBody) -> dict[str, Any]:
    """Re-render a My Voice mix with new clarity, naturalness, key shift and gain."""
    m = db.get_mix(mix_id)
    if not m:
        raise HTTPException(404, "Mix not found")
    if m.get("kind") != "ai_voice":
        raise HTTPException(400, "Remix controls are only available for My Voice mixes.")
    try:
        result = studio.rebuild_mix(
            mix_id,
            overrides={
                "vocal_gain_db": body.vocal_gain_db,
                "inst_gain_db": body.inst_gain_db,
                "key_semitones": body.key_semitones,
                "clarity": body.clarity,
                "natural": body.natural,
            },
        )
        return mix_out(result)
    except studio.RemixBusy as exc:
        raise HTTPException(409, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"Remix failed: {str(exc)[:300]}") from exc


# ---------------------------------------------------------------------------
# meta / health
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "app": config.APP_NAME,
        "version": config.APP_VERSION,
        "engines": {
            "ffmpeg": bool(config.FFMPEG and Path(config.FFMPEG).exists()),
            "separation": {"installed": config.VENV_PY.exists(), "model": config.DEMUCS_MODEL, "name": "Demucs htdemucs", "fallback": "Quick DSP"},
            "voice": voice.voice_engine_info(),
            "lyrics": {"provider": "LRCLIB", "url": "https://lrclib.net"},
        },
    }


# ---------------------------------------------------------------------------
# tracks
# ---------------------------------------------------------------------------

@app.get("/api/tracks")
def list_tracks() -> list[dict[str, Any]]:
    return [track_out(t) for t in db.list_tracks()]


@app.get("/api/tracks/{track_id}")
def get_track(track_id: str) -> dict[str, Any]:
    return track_out(_track_or_404(track_id))


@app.post("/api/tracks", status_code=201)
def upload_track(
    file: UploadFile = File(...),
    title: str = Form(""),
    artist: str = Form(""),
    auto_lyrics: bool = Form(True),
) -> dict[str, Any]:
    suffix = Path(file.filename or "track.mp3").suffix.lower()
    if suffix not in config.ALLOWED_AUDIO_EXT:
        raise HTTPException(400, f"Unsupported audio format '{suffix or 'unknown'}'. Try MP3, WAV, FLAC, OGG, M4A, AAC or OPUS.")
    data = _read_upload(file, config.MAX_UPLOAD_MB)
    try:
        samples = audio.decode_audio(data)
        duration = len(samples) / audio.SR
        wave = audio.waveform(samples)
    except audio.AudioError as exc:
        raise HTTPException(400, str(exc)) from exc
    if duration < 2.0:
        raise HTTPException(400, "That audio file is too short to use as a song (under 2 seconds).")
    parsed_title, parsed_artist = _parse_filename(file.filename or "")
    title_clean = _clean_title(title, parsed_title)
    artist_clean = _clean_artist(artist or parsed_artist)
    # temp file first, then move into the track folder once we have an id
    tmp_path = config.TMP_DIR / f"upload_{db.new_id()}{suffix}"
    tmp_path.write_bytes(data)
    cover_seed = random.randint(0, 5)
    track = db.create_track(
        title=title_clean, artist=artist_clean, file_path=str(tmp_path),
        source_filename=file.filename or f"{title_clean}{suffix}", duration=duration, wave=wave, cover_seed=cover_seed,
    )
    try:
        final_path = config.track_dir(track["id"]) / f"original{suffix}"
        shutil.move(str(tmp_path), str(final_path))
        track = db.update_track(track["id"], file_path=str(final_path)) or track
        if auto_lyrics:
            try:
                cands = lyrics.search_lrclib(title=title_clean, artist=artist_clean, duration=duration)
                if cands:
                    best = cands[0]
                    parsed = lyrics.parse_lyrics(best["text"], duration)
                    if parsed["lines"]:
                        track = db.update_track(
                            track["id"], lyrics_json=parsed["lines"], lyrics_synced=parsed["synced"],
                            lyrics_source=f"LRCLIB · {best['track_name']} — {best['artist_name']}",
                        ) or track
            except Exception as exc:  # noqa: BLE001 - lyric lookup is best-effort
                print(f"[lyrics] auto lookup skipped: {exc}", flush=True)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        shutil.rmtree(config.track_dir(track["id"]), ignore_errors=True)
        db.delete_track(track["id"])
        raise
    return track_out(track)


@app.patch("/api/tracks/{track_id}")
def update_track(track_id: str, body: dict[str, Any]) -> dict[str, Any]:
    track = _track_or_404(track_id)
    fields: dict[str, Any] = {}
    if "title" in body:
        fields["title"] = _clean_title(str(body["title"]), track["title"])
    if "artist" in body:
        fields["artist"] = _clean_artist(str(body["artist"]))
    updated = db.update_track(track_id, **fields) if fields else track
    return track_out(updated or track)


@app.delete("/api/tracks/{track_id}")
def delete_track(track_id: str) -> dict[str, Any]:
    track = _track_or_404(track_id)
    active = db.active_job("separate", track_id) or db.active_job("ai_voice", track_id)
    if active:
        raise HTTPException(409, "This track has a job running — wait for it to finish before deleting.")
    db.delete_track(track_id)
    # Demo originals live in data/demo and are shared; each track's folder only holds renders/uploads.
    shutil.rmtree(config.TRACKS_DIR / track_id, ignore_errors=True)
    return {"ok": True}


@app.get("/api/tracks/{track_id}/audio")
def stream_track(track_id: str, variant: str = Query("original")):
    track = _track_or_404(track_id)
    if variant == "original":
        path = track["file_path"]
    elif variant == "instrumental":
        path = track.get("instrumental_path")
    elif variant == "vocals":
        path = track.get("vocals_path")
    else:
        raise HTTPException(400, "variant must be original, instrumental or vocals")
    if not _exists(path):
        raise HTTPException(404, f"The {variant} audio is not available yet.")
    return FileResponse(path, media_type=_media_type(path))


@app.get("/api/tracks/{track_id}/download")
def download_track(track_id: str, variant: str = Query("original")):
    track = _track_or_404(track_id)
    if variant == "original":
        path = track["file_path"]
    elif variant in ("instrumental", "vocals"):
        path = track.get(f"{variant}_path")
    else:
        raise HTTPException(400, "Invalid variant")
    if not _exists(path):
        raise HTTPException(404, "Audio not available")
    name = re.sub(r"[^A-Za-z0-9 _.-]+", "", f"{track['title']} - {variant}{Path(path).suffix}").strip()
    return FileResponse(path, media_type=_media_type(path), filename=name)


# ---------------------------------------------------------------------------
# lyrics
# ---------------------------------------------------------------------------

@app.get("/api/tracks/{track_id}/lyrics/candidates")
def lyrics_candidates(track_id: str, q: str | None = None) -> dict[str, Any]:
    track = _track_or_404(track_id)
    try:
        if q and q.strip():
            cands = lyrics.search_lrclib(query=q.strip())
        else:
            cands = lyrics.search_lrclib(title=track["title"], artist=track["artist"], duration=track["duration"])
            if not cands:
                cands = lyrics.search_lrclib(query=f"{track['title']} {track['artist']}".strip())
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"candidates": cands}


@app.post("/api/tracks/{track_id}/lyrics/auto")
def lyrics_auto(track_id: str, body: AutoLyricsBody | None = None) -> dict[str, Any]:
    track = _track_or_404(track_id)
    query = (body.query if body else None) or None
    try:
        if query:
            cands = lyrics.search_lrclib(query=query)
        else:
            cands = lyrics.search_lrclib(title=track["title"], artist=track["artist"], duration=track["duration"])
            if not cands:
                cands = lyrics.search_lrclib(query=f"{track['title']} {track['artist']}".strip())
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)) from exc
    if not cands:
        raise HTTPException(404, "No lyrics found for that search. Try a different title or paste them yourself.")
    best = cands[0]
    parsed = lyrics.parse_lyrics(best["text"], track["duration"])
    if not parsed["lines"]:
        raise HTTPException(422, "The lyrics source came back empty — try another match.")
    updated = db.update_track(
        track_id, lyrics_json=parsed["lines"], lyrics_synced=parsed["synced"],
        lyrics_source=f"LRCLIB · {best['track_name']} — {best['artist_name']}",
    )
    return {"track": track_out(updated or track), "matched": {"track_name": best["track_name"], "artist_name": best["artist_name"], "synced": parsed["synced"]}}


@app.put("/api/tracks/{track_id}/lyrics")
def lyrics_save(track_id: str, body: LyricsBody) -> dict[str, Any]:
    track = _track_or_404(track_id)
    parsed = lyrics.parse_lyrics(body.text, track["duration"])
    updated = db.update_track(
        track_id, lyrics_json=parsed["lines"], lyrics_synced=parsed["synced"],
        lyrics_source=(body.source or "Custom") if parsed["lines"] else None,
    )
    return track_out(updated or track)


# ---------------------------------------------------------------------------
# separation
# ---------------------------------------------------------------------------

def _run_separation_job(job_id: str, track_id: str, engine: str) -> None:
    def progress(p: float, stage: str) -> None:
        db.update_job(job_id, status="running", progress=round(float(p), 1), stage=stage)

    db.update_job(job_id, status="running", progress=1, stage="Queued")
    try:
        result = separation.separate_track(track_id, engine=engine, progress=progress)
        msg = "Instrumental & vocals are ready ✨" if result.get("engine") != "dsp-fallback" else "Ready using Quick DSP fallback"
        db.update_job(job_id, status="done", progress=100, stage=msg, result=result)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        job = db.get_job(job_id)
        if job and job["status"] not in ("done", "error"):
            db.update_job(job_id, status="error", stage="Vocal removal failed", error=str(exc)[:600] or "Vocal removal failed")


@app.post("/api/tracks/{track_id}/separate", status_code=202)
def start_separation(track_id: str, body: SeparateBody | None = None) -> dict[str, Any]:
    track = _track_or_404(track_id)
    engine = (body.engine if body else "demucs") or "demucs"
    if engine not in ("demucs", "dsp"):
        raise HTTPException(400, "engine must be 'demucs' or 'dsp'")
    force = bool(body.force) if body else False
    stems_exist = bool(track.get("instrumental_path") and track.get("vocals_path") and _exists(track["instrumental_path"]) and _exists(track["vocals_path"]))
    current_engine = track.get("separation_engine") or ""
    if stems_exist and not force and engine == "demucs" and current_engine in ("htdemucs", "studio-reference"):
        # already separated with AI-quality stems: report an instantly-done job so the UI flow stays consistent
        job = db.create_job("separate", track_id=track_id, stage="Stems already separated")
        db.update_job(job["id"], status="done", progress=100, stage="Instrumental is ready ✨", result={"engine": current_engine, "cached": True})
        return job_out(job)
    existing = db.active_job("separate", track_id)
    if existing:
        return job_out(existing)
    job = db.create_job("separate", track_id=track_id, stage="Queued for vocal removal")
    _spawn(_run_separation_job, job["id"], track_id, engine, _job_id=job["id"])
    return job_out(job)


# ---------------------------------------------------------------------------
# mixing
# ---------------------------------------------------------------------------

@app.post("/api/tracks/{track_id}/mixes", status_code=201)
def create_mix_endpoint(
    track_id: str,
    file: UploadFile = File(...),
    kind: str = Form("karaoke"),
    title: str = Form(""),
    vocal_gain_db: float = Form(0.0),
    inst_gain_db: float = Form(0.0),
    offset_ms: float = Form(0.0),
    auto_align: bool = Form(False),
    polish: bool = Form(True),
) -> dict[str, Any]:
    track = _track_or_404(track_id)
    if kind not in ("karaoke", "import", "custom"):
        kind = "custom"
    suffix = Path(file.filename or "take.webm").suffix.lower()
    if suffix not in config.ALLOWED_RECORDING_EXT and not (file.content_type or "").startswith("audio/"):
        raise HTTPException(400, "Unsupported recording format. Try MP3, WAV, M4A, OGG, FLAC or WEBM.")
    data = _read_upload(file, 80)
    try:
        vocal = audio.decode_audio(data)
    except audio.AudioError as exc:
        raise HTTPException(400, f"We couldn't read that recording: {exc}") from exc
    vocal = audio.to_stereo(vocal)
    if len(vocal) < int(0.25 * audio.SR):
        raise HTTPException(400, "That recording is too short to mix.")

    duration = float(track.get("duration") or audio.probe_duration(track["file_path"]))
    has_inst = _exists(track.get("instrumental_path"))
    inst_path = Path(track["instrumental_path"]) if has_inst else Path(track["file_path"])
    inst = audio.decode_audio(inst_path)

    used_offset = float(np.clip(offset_ms, -60000, 60000))
    align_info: dict[str, Any] = {"applied": False, "confidence": 0.0}
    if auto_align and _exists(track.get("vocals_path")):
        try:
            guide = audio.decode_audio(track["vocals_path"])
            detected, conf = audio.auto_align_offset_ms(vocal, guide)
            align_info = {"applied": bool(conf >= 0.25), "confidence": round(conf, 3), "detected_ms": round(detected, 1)}
            if conf >= 0.25:
                used_offset = float(np.clip(detected, -20000, 20000))
        except Exception as exc:  # noqa: BLE001
            print(f"[mix] auto-align skipped: {exc}", flush=True)
    used_offset = round(used_offset, 1)
    vocal_gain_db = float(np.clip(vocal_gain_db, -24.0, 18.0))
    inst_gain_db = float(np.clip(inst_gain_db, -24.0, 12.0))

    mixed = audio.mix_audio(
        inst, vocal, vocal_gain_db=vocal_gain_db, inst_gain_db=inst_gain_db, offset_ms=used_offset,
        polish=polish, target_duration=(None if not has_inst else duration + 0.35),
    )
    mix_id = db.new_id("mix_")
    wav_path = config.MIXES_DIR / f"{mix_id}.wav"
    mp3_path = config.MIXES_DIR / f"{mix_id}.mp3"
    audio.save_mp3_and_wav(mixed, wav_path, mp3_path)

    default_titles = {"karaoke": f"{track['title']} · Karaoke take", "import": f"{track['title']} · My take", "custom": f"{track['title']} · Studio mix"}
    mix_title = _clean_title(title, default_titles[kind])
    saved_vocal = None
    try:
        # keep a previewable vocal reference only when the take includes the singer's voice neatly
        saved_vocal = config.MIXES_DIR / f"{mix_id}_vocal.mp3"
        audio.encode_audio(vocal[: len(mixed)], saved_vocal, fmt="mp3")
    except Exception:
        saved_vocal = None

    created = db.create_mix(
        track_id=track_id, track_title=track["title"], artist=track.get("artist"), title=mix_title, kind=kind,
        path=str(wav_path), vocal_path=str(saved_vocal) if saved_vocal else None, duration=round(len(mixed) / audio.SR, 2),
        wave=audio.waveform(mixed), vocal_wave=audio.waveform(vocal), vocal_gain_db=vocal_gain_db, inst_gain_db=inst_gain_db,
        offset_ms=used_offset, engine="studio-mix",
        settings={
            "auto_align": auto_align, "align": align_info, "polish": polish, "used_original_instead_of_instrumental": not has_inst,
            "source_filename": file.filename or "take.webm",
        },
    )
    return mix_out(created)


# ---------------------------------------------------------------------------
# voices
# ---------------------------------------------------------------------------

@app.get("/api/voices")
def list_voices() -> list[dict[str, Any]]:
    return [voice_out(v) for v in db.list_voices()]


@app.post("/api/voices", status_code=201)
def create_voice_endpoint(name: str = Form("My voice"), file: UploadFile = File(...)) -> dict[str, Any]:
    suffix = Path(file.filename or "sample.webm").suffix.lower()
    if suffix not in config.ALLOWED_RECORDING_EXT and not (file.content_type or "").startswith("audio/"):
        raise HTTPException(400, "Unsupported sample format. Try MP3, WAV, M4A, OGG, FLAC or WEBM.")
    data = _read_upload(file, 35)
    try:
        samples, duration, wave, note = voice.prepare_voice_sample(data)
    except audio.AudioError as exc:
        raise HTTPException(400, str(exc)) from exc
    clean_name = _clean_title(name, "My voice")
    voice_row = db.create_voice(name=clean_name, sample_path="", duration=duration, wave=wave, note=note)
    vdir = config.voice_dir(voice_row["id"])
    sample_path = vdir / "sample.wav"
    try:
        audio.encode_audio(samples, sample_path, fmt="wav")
    except Exception:
        shutil.rmtree(vdir, ignore_errors=True)
        db.delete_voice(voice_row["id"])
        raise
    voice_row = db.update_voice_path(voice_row["id"], str(sample_path)) or voice_row
    return voice_out(voice_row)


@app.delete("/api/voices/{voice_id}")
def delete_voice_endpoint(voice_id: str) -> dict[str, Any]:
    _voice_or_404(voice_id)
    jobs = db.list_jobs(20)
    for j in jobs:
        if j["type"] == "ai_voice" and j["voice_id"] == voice_id and j["status"] in ("queued", "running"):
            raise HTTPException(409, "This voice is being used for a running job — wait for it to finish.")
    db.delete_voice(voice_id)
    shutil.rmtree(config.VOICES_DIR / voice_id, ignore_errors=True)
    return {"ok": True}


@app.get("/api/voices/{voice_id}/audio")
def stream_voice_sample(voice_id: str) -> FileResponse:
    v = _voice_or_404(voice_id)
    if not _exists(v["sample_path"]):
        raise HTTPException(404, "Voice sample not found")
    return FileResponse(v["sample_path"], media_type="audio/wav")


# ---------------------------------------------------------------------------
# AI voice jobs
# ---------------------------------------------------------------------------

@app.post("/api/tracks/{track_id}/voice", status_code=202)
def start_voice_job(track_id: str, body: VoiceBody) -> dict[str, Any]:
    track = _track_or_404(track_id)
    _voice_or_404(body.voice_id)
    if float(track.get("duration") or 0.0) > 421.0:
        raise HTTPException(400, "My Voice currently handles songs up to 7 minutes long.")
    existing = db.active_job("ai_voice", track_id)
    if existing:
        raise HTTPException(409, "A voice mix is already cooking for this track.")
    job = db.create_job("ai_voice", track_id=track_id, voice_id=body.voice_id, stage="Queued for voice magic")
    params = body.model_dump()
    _spawn(voice.run_voice_job, job["id"], track_id, body.voice_id, params, _job_id=job["id"])
    return job_out(job)


# ---------------------------------------------------------------------------
# jobs
# ---------------------------------------------------------------------------

@app.get("/api/jobs")
def list_jobs(limit: int = Query(15, ge=1, le=50)) -> list[dict[str, Any]]:
    return [job_out(j) for j in db.list_jobs(limit)]


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    j = db.get_job(job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    return job_out(j)


# ---------------------------------------------------------------------------
# mixes
# ---------------------------------------------------------------------------

@app.get("/api/mixes")
def list_mixes() -> list[dict[str, Any]]:
    return [mix_out(m) for m in db.list_mixes()]


@app.get("/api/mixes/{mix_id}")
def get_mix(mix_id: str) -> dict[str, Any]:
    m = db.get_mix(mix_id)
    if not m:
        raise HTTPException(404, "Mix not found")
    return mix_out(m)


@app.get("/api/mixes/{mix_id}/audio")
def stream_mix(mix_id: str) -> FileResponse:
    m = db.get_mix(mix_id)
    if not m:
        raise HTTPException(404, "Mix not found")
    mp3 = Path(m["path"]).with_suffix(".mp3")
    path = mp3 if mp3.exists() else Path(m["path"])
    if not path.exists():
        raise HTTPException(404, "Audio file missing")
    return FileResponse(path, media_type=_media_type(path))


@app.get("/api/mixes/{mix_id}/vocal")
def stream_mix_vocal(mix_id: str) -> FileResponse:
    m = db.get_mix(mix_id)
    if not m or not _exists(m.get("vocal_path")):
        raise HTTPException(404, "Vocal preview not available")
    return FileResponse(m["vocal_path"], media_type=_media_type(m["vocal_path"]))


@app.get("/api/mixes/{mix_id}/download")
def download_mix(mix_id: str, format: str = Query("mp3", pattern="^(mp3|wav)$")) -> FileResponse:
    m = db.get_mix(mix_id)
    if not m:
        raise HTTPException(404, "Mix not found")
    path = Path(m["path"]).with_suffix(f".{format}")
    if not path.exists():
        path = Path(m["path"])
    if not path.exists():
        raise HTTPException(404, "Audio file missing")
    name = re.sub(r"[^A-Za-z0-9 _.-]+", "", m["title"]).strip() or "vocolex-mix"
    return FileResponse(path, media_type=_media_type(path), filename=f"{name}.{format}")


@app.delete("/api/mixes/{mix_id}")
def delete_mix_endpoint(mix_id: str) -> dict[str, Any]:
    m = db.get_mix(mix_id)
    if not m:
        raise HTTPException(404, "Mix not found")
    db.delete_mix(mix_id)
    # Mix files are named after a separate random id, so remove the recorded paths themselves
    # (plus any legacy files that used the mix id).
    for recorded in (m.get("path"), m.get("vocal_path")):
        if recorded:
            for p in (Path(recorded), Path(recorded).with_suffix(".mp3")):
                p.unlink(missing_ok=True)
    for p in config.MIXES_DIR.glob(f"{mix_id}*"):
        p.unlink(missing_ok=True)
    return {"ok": True}


# ---------------------------------------------------------------------------
# static SPA
# ---------------------------------------------------------------------------

if config.WEB_DIST.exists():
    assets_dir = config.WEB_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    if full_path.startswith("api/"):
        return JSONResponse({"detail": "Not found"}, status_code=404)
    dist = config.WEB_DIST
    if not dist.exists():
        return JSONResponse({"app": config.APP_NAME, "message": "Frontend not built yet. Run `npm run build` in web/.", "docs": "/docs"})
    candidate = (dist / full_path).resolve()
    try:
        candidate.relative_to(dist.resolve())
    except ValueError:
        candidate = dist / "index.html"
    if full_path and candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(dist / "index.html", media_type="text/html")
