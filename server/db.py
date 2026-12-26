"""Small SQLite layer for Vocolex (stdlib only, no ORM)."""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from . import config

_LOCK = threading.RLock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id(prefix: str = "") -> str:
    return f"{prefix}{uuid.uuid4().hex[:12]}"


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(config.DB_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA = """
CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL DEFAULT 'Unknown artist',
    file_path TEXT NOT NULL,
    source_filename TEXT,
    duration REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    lyrics_json TEXT,
    lyrics_source TEXT,
    lyrics_synced INTEGER NOT NULL DEFAULT 0,
    instrumental_path TEXT,
    vocals_path TEXT,
    separated_at TEXT,
    separation_engine TEXT,
    wave_json TEXT,
    inst_wave_json TEXT,
    vocal_wave_json TEXT,
    cover_seed INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    bpm INTEGER
);

CREATE TABLE IF NOT EXISTS voices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    sample_path TEXT NOT NULL,
    duration REAL NOT NULL DEFAULT 0,
    wave_json TEXT,
    created_at TEXT NOT NULL,
    note TEXT
);

CREATE TABLE IF NOT EXISTS mixes (
    id TEXT PRIMARY KEY,
    track_id TEXT,
    track_title TEXT,
    artist TEXT,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'karaoke',
    path TEXT NOT NULL,
    vocal_path TEXT,
    duration REAL NOT NULL DEFAULT 0,
    wave_json TEXT,
    vocal_wave_json TEXT,
    vocal_gain_db REAL NOT NULL DEFAULT 0,
    inst_gain_db REAL NOT NULL DEFAULT 0,
    offset_ms REAL NOT NULL DEFAULT 0,
    voice_id TEXT,
    voice_name TEXT,
    engine TEXT,
    settings_json TEXT,
    stem_vocal_path TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    progress REAL NOT NULL DEFAULT 0,
    stage TEXT,
    track_id TEXT,
    voice_id TEXT,
    mix_id TEXT,
    error TEXT,
    result_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_updated ON jobs(updated_at);
CREATE INDEX IF NOT EXISTS idx_mixes_created ON mixes(created_at);
"""


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, ddl: str) -> None:
    existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")


def init_db() -> None:
    with _LOCK, connect() as conn:
        conn.executescript(SCHEMA)
        # Gentle migration for databases created before the remix studio existed.
        _ensure_column(conn, "mixes", "stem_vocal_path", "TEXT")


# ----------------------------------------------------------------------------
# generic helpers
# ----------------------------------------------------------------------------

def _row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row is not None else None


def _json_loads(value: str | None, default: Any = None) -> Any:
    if not value:
        return default
    try:
        return json.loads(value)
    except Exception:
        return default


# ----------------------------------------------------------------------------
# tracks
# ----------------------------------------------------------------------------

def list_tracks() -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute("SELECT * FROM tracks ORDER BY created_at DESC, rowid DESC").fetchall()
    return [dict(r) for r in rows]


def get_track(track_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM tracks WHERE id = ?", (track_id,)).fetchone()
    return _row_to_dict(row)


def create_track(
    *,
    title: str,
    artist: str,
    file_path: str,
    source_filename: str,
    duration: float,
    wave: list[float],
    cover_seed: int,
    is_demo: bool = False,
    bpm: int | None = None,
) -> dict[str, Any]:
    track_id = new_id("trk_")
    with _LOCK, connect() as conn:
        conn.execute(
            """INSERT INTO tracks (id, title, artist, file_path, source_filename, duration, created_at,
                                   wave_json, cover_seed, is_demo, bpm)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                track_id, title, artist, file_path, source_filename, duration, now_iso(),
                json.dumps(wave), cover_seed, int(is_demo), bpm,
            ),
        )
    return get_track(track_id)  # type: ignore[return-value]


def update_track(track_id: str, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_track(track_id)
    encoded = {}
    for key, value in fields.items():
        if key in ("lyrics_json", "wave_json", "inst_wave_json", "vocal_wave_json") and value is not None:
            encoded[key] = value if isinstance(value, str) else json.dumps(value)
        elif key == "lyrics_synced":
            encoded[key] = bool(value)
        else:
            encoded[key] = value
    cols = ", ".join(f"{k} = ?" for k in encoded)
    with _LOCK, connect() as conn:
        conn.execute(f"UPDATE tracks SET {cols} WHERE id = ?", [*encoded.values(), track_id])
    return get_track(track_id)


def delete_track(track_id: str) -> None:
    with _LOCK, connect() as conn:
        conn.execute("DELETE FROM tracks WHERE id = ?", (track_id,))


# ----------------------------------------------------------------------------
# voices
# ----------------------------------------------------------------------------

def list_voices() -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute("SELECT * FROM voices ORDER BY created_at DESC, rowid DESC").fetchall()
    return [dict(r) for r in rows]


def get_voice(voice_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM voices WHERE id = ?", (voice_id,)).fetchone()
    return _row_to_dict(row)


def create_voice(*, name: str, sample_path: str, duration: float, wave: list[float], note: str | None = None) -> dict[str, Any]:
    voice_id = new_id("voc_")
    with _LOCK, connect() as conn:
        conn.execute(
            """INSERT INTO voices (id, name, sample_path, duration, wave_json, created_at, note)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (voice_id, name, sample_path, duration, json.dumps(wave), now_iso(), note),
        )
    return get_voice(voice_id)  # type: ignore[return-value]


def update_voice_path(voice_id: str, sample_path: str) -> dict[str, Any] | None:
    with _LOCK, connect() as conn:
        conn.execute("UPDATE voices SET sample_path = ? WHERE id = ?", (sample_path, voice_id))
    return get_voice(voice_id)


def delete_voice(voice_id: str) -> None:
    with _LOCK, connect() as conn:
        conn.execute("DELETE FROM voices WHERE id = ?", (voice_id,))


# ----------------------------------------------------------------------------
# mixes
# ----------------------------------------------------------------------------

def list_mixes() -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute("SELECT * FROM mixes ORDER BY created_at DESC, rowid DESC").fetchall()
    return [dict(r) for r in rows]


def get_mix(mix_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM mixes WHERE id = ?", (mix_id,)).fetchone()
    return _row_to_dict(row)


def create_mix(
    *,
    track_id: str | None,
    track_title: str | None,
    artist: str | None,
    title: str,
    kind: str,
    path: str,
    vocal_path: str | None,
    duration: float,
    wave: list[float],
    vocal_wave: list[float] | None,
    vocal_gain_db: float,
    inst_gain_db: float,
    offset_ms: float,
    voice_id: str | None = None,
    voice_name: str | None = None,
    engine: str | None = None,
    settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    mix_id = new_id("mix_")
    with _LOCK, connect() as conn:
        conn.execute(
            """INSERT INTO mixes (id, track_id, track_title, artist, title, kind, path, vocal_path, duration,
                                  wave_json, vocal_wave_json, vocal_gain_db, inst_gain_db, offset_ms,
                                  voice_id, voice_name, engine, settings_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                mix_id, track_id, track_title, artist, title, kind, path, vocal_path, duration,
                json.dumps(wave), json.dumps(vocal_wave) if vocal_wave is not None else None,
                vocal_gain_db, inst_gain_db, offset_ms, voice_id, voice_name, engine,
                json.dumps(settings or {}), now_iso(),
            ),
        )
    return get_mix(mix_id)  # type: ignore[return-value]


def delete_mix(mix_id: str) -> None:
    with _LOCK, connect() as conn:
        conn.execute("DELETE FROM mixes WHERE id = ?", (mix_id,))


def update_mix_stem(mix_id: str, stem_vocal_path: str, settings: dict[str, Any]) -> dict[str, Any] | None:
    """Store the converted vocal stem and remix settings for fast re-rendering."""
    with _LOCK, connect() as conn:
        conn.execute(
            "UPDATE mixes SET stem_vocal_path = ?, settings_json = ? WHERE id = ?",
            (stem_vocal_path, json.dumps(settings), mix_id),
        )
    return get_mix(mix_id)


def update_mix_render(
    mix_id: str,
    wave: list[float],
    vocal_wave: list[float],
    vocal_gain_db: float,
    inst_gain_db: float,
    duration: float,
    settings: dict[str, Any],
) -> dict[str, Any] | None:
    """Update mix audio and remix settings after re-rendering."""
    with _LOCK, connect() as conn:
        conn.execute(
            """UPDATE mixes SET wave_json = ?, vocal_wave_json = ?, vocal_gain_db = ?, inst_gain_db = ?,
                              duration = ?, settings_json = ? WHERE id = ?""",
            (
                json.dumps(wave),
                json.dumps(vocal_wave),
                vocal_gain_db,
                inst_gain_db,
                duration,
                json.dumps(settings),
                mix_id,
            ),
        )
    return get_mix(mix_id)


# ----------------------------------------------------------------------------
# jobs
# ----------------------------------------------------------------------------

def create_job(job_type: str, *, track_id: str | None = None, voice_id: str | None = None, stage: str = "Queued") -> dict[str, Any]:
    job_id = new_id("job_")
    ts = now_iso()
    with _LOCK, connect() as conn:
        conn.execute(
            """INSERT INTO jobs (id, type, status, progress, stage, track_id, voice_id, created_at, updated_at)
               VALUES (?, ?, 'queued', 0, ?, ?, ?, ?, ?)""",
            (job_id, job_type, stage, track_id, voice_id, ts, ts),
        )
    return get_job(job_id)  # type: ignore[return-value]


def update_job(job_id: str, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_job(job_id)
    if "result" in fields:
        fields["result_json"] = json.dumps(fields.pop("result"))
    cols = ", ".join(f"{k} = ?" for k in fields)
    with _LOCK, connect() as conn:
        conn.execute(
            f"UPDATE jobs SET {cols}, updated_at = ? WHERE id = ?",
            [*fields.values(), now_iso(), job_id],
        )
    return get_job(job_id)


def get_job(job_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    return _row_to_dict(row)


def list_jobs(limit: int = 20) -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def active_job(job_type: str, track_id: str | None = None) -> dict[str, Any] | None:
    query = "SELECT * FROM jobs WHERE type = ? AND status IN ('queued', 'running')"
    params: list[Any] = [job_type]
    if track_id is not None:
        query += " AND track_id = ?"
        params.append(track_id)
    query += " ORDER BY created_at DESC, rowid DESC LIMIT 1"
    with connect() as conn:
        row = conn.execute(query, params).fetchone()
    return _row_to_dict(row)


def mark_stale_jobs() -> None:
    """Jobs left running by a previous server process can never finish."""
    with _LOCK, connect() as conn:
        conn.execute(
            "UPDATE jobs SET status = 'error', stage = 'Interrupted', error = 'The server restarted before this job finished.', updated_at = ? "
            "WHERE status IN ('queued', 'running')",
            (now_iso(),),
        )


def prune_jobs(keep: int = 40) -> None:
    with _LOCK, connect() as conn:
        conn.execute(
            "DELETE FROM jobs WHERE id NOT IN (SELECT id FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT ?)",
            (keep,),
        )
