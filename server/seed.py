"""First-run seeding: add the three original demo songs to an empty library."""
from __future__ import annotations

from . import db, demo_audio


def seed_if_empty() -> None:
    if db.list_tracks():
        return
    records = demo_audio.generate_demo_library()
    for i, rec in enumerate(reversed(records)):  # keep Midnight Bloom first/newest
        track = db.create_track(
            title=rec["title"],
            artist=rec["artist"],
            file_path=rec["original_path"],
            source_filename=f"{rec['title']}.mp3",
            duration=float(rec["duration"]),
            wave=rec["wave"],
            cover_seed=int(rec["cover_seed"]),
            is_demo=True,
            bpm=rec.get("bpm"),
        )
        db.update_track(
            track["id"],
            lyrics_json=rec["lyrics"],
            lyrics_source="Vocolex Originals",
            lyrics_synced=True,
            instrumental_path=rec["instrumental_path"],
            vocals_path=rec["vocals_path"],
            separated_at=db.now_iso(),
            separation_engine="studio-reference",
            inst_wave_json=rec["inst_wave"],
            vocal_wave_json=rec["vocal_wave"],
        )
