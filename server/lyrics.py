"""Lyrics lookup (LRCLIB) and LRC / SRT / plain-text parsing."""
from __future__ import annotations

import re
from typing import Any

import httpx

from . import config

_LRC_TIME = re.compile(r"\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]")
_SRT_TIME = re.compile(r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})")
_META = re.compile(r"^\[(ar|al|ti|au|by|offset|length|re|ve|tool|encoding):", re.IGNORECASE)


def _strip_credit_lines(text: str) -> str:
    text = re.sub(r"^\s*(作词|作曲|编曲|制作人|Lyrics by|Composed by|Produced by|Written by)\s*[:：].*$", "", text, flags=re.IGNORECASE | re.MULTILINE)
    return text.strip()


def _clean_line(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def parse_lyrics(text: str | None, duration: float) -> dict[str, Any]:
    """Turn LRC, SRT or plain lyrics into timed lines for the karaoke stage."""
    if not text or not text.strip():
        return {"synced": False, "lines": [], "raw": ""}
    raw = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    duration = max(1.0, float(duration or 0))

    if len(_LRC_TIME.findall(raw)) >= 1:
        lines: list[dict[str, Any]] = []
        for raw_line in raw.split("\n"):
            if _META.match(raw_line.strip()) or not raw_line.strip():
                continue
            stamps = list(_LRC_TIME.finditer(raw_line))
            if not stamps:
                continue
            lyric = _clean_line(_LRC_TIME.sub("", raw_line))
            if not lyric:
                # empty timestamp lines mark gaps/instrumental breaks
                continue
            for m in stamps:
                minutes, seconds = int(m.group(1)), int(m.group(2))
                frac = m.group(3) or "0"
                frac_s = int(frac) / (10 ** len(frac))
                lines.append({"start": minutes * 60 + seconds + frac_s, "text": lyric})
        if not lines:
            return {"synced": False, "lines": [], "raw": raw}
        lines.sort(key=lambda item: item["start"])
        # de-duplicate identical timestamps
        deduped: list[dict[str, Any]] = []
        for item in lines:
            if deduped and abs(deduped[-1]["start"] - item["start"]) < 0.02 and deduped[-1]["text"] == item["text"]:
                continue
            deduped.append(item)
        for i, item in enumerate(deduped):
            if i + 1 < len(deduped):
                end = deduped[i + 1]["start"]
                # long gaps: hold the line for a little while, then let the stage breathe
                end = min(end, item["start"] + max(6.0, len(item["text"]) * 0.085))
            else:
                end = min(duration, item["start"] + max(5.0, len(item["text"]) * 0.085))
            item["end"] = round(max(item["start"] + 0.4, min(end, duration + 0.2)), 2)
            item["start"] = round(float(item["start"]), 2)
        return {"synced": True, "lines": _merge(deduped), "raw": raw}

    # SRT?
    if "-->" in raw:
        blocks = re.split(r"\n\s*\n", raw)
        srt_lines: list[dict[str, Any]] = []
        for block in blocks:
            m = _SRT_TIME.search(block)
            if not m:
                continue
            start = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3)) + int(m.group(4)) / (10 ** len(m.group(4)))
            end = int(m.group(5)) * 3600 + int(m.group(6)) * 60 + int(m.group(7)) + int(m.group(8)) / (10 ** len(m.group(8)))
            body = _SRT_TIME.sub("", block)
            body = "\n".join(x for x in body.split("\n") if x.strip() and not x.strip().isdigit())
            body = _clean_line(body)
            if body:
                srt_lines.append({"start": round(start, 2), "end": round(end, 2), "text": body})
        if srt_lines:
            srt_lines.sort(key=lambda item: item["start"])
            return {"synced": True, "lines": _merge(srt_lines), "raw": raw}

    # Plain text: distribute lines evenly across the song, starting after the intro.
    plain_lines = [_clean_line(l) for l in raw.split("\n") if _clean_line(l)]
    plain_lines = [l for l in plain_lines if not (l.startswith("[") and l.endswith("]") and len(l) < 30)]
    if not plain_lines:
        return {"synced": False, "lines": [], "raw": raw}
    # long paragraphs split in two for nicer karaoke pacing
    expanded: list[str] = []
    for line in plain_lines:
        if len(line) > 88 and " " in line:
            words = line.split(" ")
            mid = len(words) // 2
            expanded.append(" ".join(words[:mid]))
            expanded.append(" ".join(words[mid:]))
        else:
            expanded.append(line)
    count = len(expanded)
    intro = min(10.0, duration * 0.1)
    outro = min(8.0, duration * 0.08)
    usable = max(4.0, duration - intro - outro)
    slot = usable / count
    timed: list[dict[str, Any]] = []
    for i, line in enumerate(expanded):
        start = intro + i * slot
        end = start + slot * 0.94
        timed.append({"start": round(start, 2), "end": round(min(duration, end), 2), "text": line})
    return {"synced": False, "lines": timed, "raw": raw}


def _merge(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge LRC lines that sit on the same timestamp into two-line karaoke cards."""
    out: list[dict[str, Any]] = []
    for item in lines:
        if out and abs(out[-1]["start"] - item["start"]) < 0.03 and len(out[-1]["text"]) + len(item["text"]) < 68:
            out[-1]["text"] = f"{out[-1]['text']}\n{item['text']}"
            out[-1]["end"] = min(item["end"], out[-1]["end"] + 1.6)
        else:
            out.append(dict(item))
    return out


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", " ", (s or "").lower()).strip()


def search_lrclib(query: str | None = None, title: str | None = None, artist: str | None = None, duration: float | None = None) -> list[dict[str, Any]]:
    params: dict[str, Any] = {}
    if query:
        params["q"] = query
    else:
        if title:
            params["track_name"] = title
        if artist:
            params["artist_name"] = artist
    headers = {"User-Agent": f"{config.APP_NAME}/{config.APP_VERSION} (local karaoke studio)"}
    try:
        with httpx.Client(timeout=14.0, headers=headers) as client:
            res = client.get(f"{config.LRCLIB_BASE}/search", params=params)
            res.raise_for_status()
            raw = res.json()
    except Exception as exc:  # network errors should be friendly, not fatal
        raise RuntimeError(f"Lyrics lookup failed: {exc}") from exc
    if not isinstance(raw, list):
        return []

    def score(item: dict[str, Any]) -> tuple:
        synced = 1 if item.get("syncedLyrics") else 0
        plain = 1 if item.get("plainLyrics") else 0
        dur_diff = abs(float(item.get("duration") or 0) - float(duration)) if duration else 0.0
        title_match = 1 if _norm(item.get("trackName", "")) == _norm(title or "") else 0
        artist_match = 1 if (artist and _norm(artist) in _norm(item.get("artistName", ""))) else 0
        return (synced, plain, title_match, artist_match, -dur_diff)

    results = sorted(raw, key=score, reverse=True)
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str]] = set()
    for item in results:
        text = item.get("syncedLyrics") or item.get("plainLyrics") or ""
        key = (item.get("trackName", ""), item.get("artistName", ""), text[:80])
        if key in seen or not text:
            continue
        seen.add(key)
        out.append({
            "id": item.get("id"),
            "track_name": item.get("trackName") or "",
            "artist_name": item.get("artistName") or "",
            "album_name": item.get("albumName") or "",
            "duration": item.get("duration") or 0,
            "synced": bool(item.get("syncedLyrics")),
            "instrumental": bool(item.get("instrumental")),
            "text": text,
        })
        if len(out) >= 12:
            break
    return out


def lines_to_lrc(lines: list[dict[str, Any]]) -> str:
    out = []
    for line in lines:
        t = max(0.0, float(line.get("start", 0)))
        minutes = int(t // 60)
        seconds = t - minutes * 60
        out.append(f"[{minutes:02d}:{seconds:05.2f}]{line.get('text', '').replace(chr(10), ' / ')}")
    return "\n".join(out)
