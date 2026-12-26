import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Check,
  Clock3,
  Download,
  FileText,
  Info,
  Loader2,
  Pencil,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { api } from "../api";
import type { LyricsCandidate, Track } from "../types";
import { buildLrc, cn, formatTime } from "../lib/format";

interface Props {
  track: Track | null;
  mode: "find" | "edit";
  onClose: () => void;
  onUpdated: (track: Track) => void;
  onToast: (kind: "success" | "error" | "info", title: string, message?: string) => void;
}

function lyricsToText(track: Track): string {
  if (!track.lyrics.length) return "";
  if (track.lyrics_synced) return buildLrc(track.lyrics);
  return track.lyrics.map((l) => l.text).join("\n");
}

export default function LyricsModal({ track, mode, onClose, onUpdated, onToast }: Props) {
  const [tab, setTab] = useState<"find" | "edit">("edit");
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [applying, setApplying] = useState<number | string | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const trackIdRef = useRef<string | null>(null);

  const runSearch = useCallback(async (tid: string, q: string) => {
    setSearching(true);
    setSearchError(null);
    setSearched(false);
    setCandidates([]);
    try {
      const res = await api.lyricsCandidates(tid, q.trim() || undefined);
      setCandidates(res.candidates);
      setSearched(true);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Lyric search failed. Check your connection and try again.");
      setSearched(true);
    } finally {
      setSearching(false);
    }
  }, []);

  // Reset when a new track / mode opens the dialog.
  useEffect(() => {
    if (!track) {
      trackIdRef.current = null;
      return;
    }
    if (trackIdRef.current === `${track.id}:${mode}`) return;
    trackIdRef.current = `${track.id}:${mode}`;
    setTab(mode === "find" ? "find" : "edit");
    setText(lyricsToText(track));
    setFormError(null);
    setSearchError(null);
    setSearched(false);
    setCandidates([]);
    const q = [track.title, track.artist && track.artist !== "Unknown artist" ? track.artist : ""].filter(Boolean).join(" ");
    setQuery(q);
    if (mode === "find") void runSearch(track.id, q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, mode]);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [track, onClose]);

  useEffect(() => {
    if (!track) return;
    const t = window.setTimeout(() => dialogRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [track]);

  if (!track) return null;

  const switchTab = (next: "find" | "edit") => {
    setTab(next);
    if (next === "find" && !searched && !searching) void runSearch(track.id, query);
  };

  const applyCandidate = async (c: LyricsCandidate, idx: number) => {
    if (applying !== null) return;
    setApplying(idx);
    setFormError(null);
    try {
      const updated = await api.saveLyrics(
        track.id,
        c.text,
        `LRCLIB · ${c.track_name} — ${c.artist_name}`,
      );
      if (!updated.lyrics.length) {
        setFormError("That match had no usable lyric lines. Try another result or paste the lyrics yourself.");
        return;
      }
      onUpdated(updated);
      onToast(
        "success",
        updated.lyrics_synced ? "Synced lyrics added ✨" : "Lyrics added & auto-timed",
        updated.lyrics_synced
          ? `${updated.lyrics.length} lines from ${c.track_name}. They'll now follow along as your song plays.`
          : `${updated.lyrics.length} lines spread evenly across the song. Use Paste lyrics with LRC timestamps for exact sync.`,
      );
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't apply those lyrics.";
      setFormError(message);
    } finally {
      setApplying(null);
    }
  };

  const savePasted = async () => {
    if (saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const updated = await api.saveLyrics(track.id, text, "Custom lyrics");
      onUpdated(updated);
      if (updated.lyrics.length) {
        onToast(
          "success",
          updated.lyrics_synced ? "Timed lyrics saved ✨" : "Lyrics saved & auto-timed",
          updated.lyrics_synced
            ? `${updated.lyrics.length} timed lines are ready for karaoke.`
            : `${updated.lyrics.length} lines were spread evenly over ${formatTime(updated.duration)}. Add [mm:ss.xx] timestamps for exact sync.`,
        );
      } else {
        onToast("info", "Lyrics cleared", "You can add them again anytime.");
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't save those lyrics.");
    } finally {
      setSaving(false);
    }
  };

  const currentSource = track.lyrics_source || (track.lyrics.length ? "Custom lyrics" : "");

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal lyrics-modal" role="dialog" aria-modal="true" aria-labelledby="lyrics-modal-title" tabIndex={-1} ref={dialogRef}>
        <header className="modal__head">
          <div className="modal__title">
            <span className="card__title-icon card__title-icon--pink">
              <FileText size={18} />
            </span>
            <div>
              <h2 id="lyrics-modal-title">Lyrics for “{track.title}”</h2>
              <p>
                {track.artist} · {formatTime(track.duration)} ·{" "}
                {track.lyrics.length ? `${track.lyrics.length} lines${track.lyrics_synced ? " · synced" : " · auto-timed"}` : "no lyrics yet"}
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close lyrics editor">
            <X size={19} />
          </button>
        </header>

        <div className="modal__tabs" role="tablist" aria-label="Lyrics options">
          <button type="button" role="tab" aria-selected={tab === "find"} className={cn("modal__tab", tab === "find" && "is-active")} onClick={() => switchTab("find")}>
            <Search size={15} /> Find synced lyrics
          </button>
          <button type="button" role="tab" aria-selected={tab === "edit"} className={cn("modal__tab", tab === "edit" && "is-active")} onClick={() => switchTab("edit")}>
            <Pencil size={15} /> Paste or edit lyrics
          </button>
        </div>

        <div className="modal__body">
          {formError && (
            <div className="inline-error" role="alert">
              <TriangleAlert size={15} /> {formError}
            </div>
          )}

          {tab === "find" ? (
            <div className="lyrics-find">
              <form
                className="lyrics-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(track.id, query);
                }}
              >
                <div className="lyrics-search__input">
                  <Search size={16} />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Song title and artist…"
                    aria-label="Search LRCLIB for lyrics"
                  />
                </div>
                <button type="submit" className="gradient-btn gradient-btn--sm" disabled={searching}>
                  {searching ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} Search
                </button>
              </form>
              <p className="lyrics-find__hint">
                <Info size={13} /> Searching the free LRCLIB database for synced (.lrc) lyrics. Matches are ranked by title, artist
                and how closely the length lines up with your audio.
              </p>

              {searching ? (
                <div className="lyrics-skeletons" aria-label="Searching">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="lyrics-skeleton">
                      <span className="skeleton skeleton--line" />
                      <span className="skeleton skeleton--line skeleton--short" />
                    </div>
                  ))}
                </div>
              ) : searchError ? (
                <div className="inline-error" role="alert">
                  <TriangleAlert size={15} /> {searchError}
                </div>
              ) : searched && candidates.length === 0 ? (
                <div className="lyrics-none">
                  <div className="empty-orb empty-orb--sm">
                    <Search size={20} />
                  </div>
                  <h3>No matches found</h3>
                  <p>
                    LRCLIB came up empty for “{query}”. Try simplifying the search (just the song title), or switch to{" "}
                    <button type="button" className="inline-link" onClick={() => switchTab("edit")}>
                      Paste or edit lyrics
                    </button>{" "}
                    and drop in your own LRC, SRT or plain text.
                  </p>
                </div>
              ) : (
                <ul className="candidate-list">
                  {candidates.map((c, idx) => {
                    const busy = applying === idx;
                    return (
                      <li key={`${c.id ?? idx}-${idx}`} className="candidate">
                        <div className="candidate__info">
                          <div className="candidate__title">
                            <strong>{c.track_name}</strong>
                            {c.synced ? (
                              <span className="pill pill--xs pill--mint">
                                <BadgeCheck size={11} /> Time-synced
                              </span>
                            ) : (
                              <span className="pill pill--xs pill--lemon">Plain text</span>
                            )}
                            {c.instrumental && <span className="pill pill--xs pill--neutral">Instrumental</span>}
                          </div>
                          <p>
                            {c.artist_name}
                            {c.album_name ? ` · ${c.album_name}` : ""}
                          </p>
                          <span className="candidate__meta">
                            <Clock3 size={11} /> {formatTime(c.duration)} · {c.text.split("\n").filter((l) => l.trim() && (!c.synced || /\[\d+:\d+/.test(l))).length} lines
                          </span>
                        </div>
                        <button type="button" className="gradient-btn gradient-btn--sm" onClick={() => void applyCandidate(c, idx)} disabled={applying !== null}>
                          {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                          {busy ? "Applying…" : "Use these"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <div className="lyrics-edit">
              <div className="lyrics-edit__bar">
                {currentSource && (
                  <span className="lyrics-edit__source" title={currentSource}>
                    <FileText size={13} /> Current: {currentSource}
                  </span>
                )}
                {track.lyrics.length > 0 && (
                  <span className="lyrics-edit__tools">
                    <a
                      className="text-btn"
                      href={`data:text/plain;charset=utf-8,${encodeURIComponent(track.lyrics_synced ? buildLrc(track.lyrics) : text)}`}
                      download={`${track.title.replace(/[^\w\- ]+/g, "").trim() || "lyrics"}.lrc`}
                    >
                      <Download size={13} /> Download .lrc
                    </a>
                    <button type="button" className="text-btn text-btn--muted" onClick={() => setText("")}>
                      <Trash2 size={13} /> Clear
                    </button>
                  </span>
                )}
              </div>
              <textarea
                className="lyrics-textarea"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={"[00:12.40] First line of the song\n[00:16.90] Second line, right on the beat\n\n…or just paste plain lyrics, one line at a time, and Vocolex will spread them across the track."}
                spellCheck={false}
                rows={12}
                aria-label="Lyrics text"
              />
              <div className="lyrics-edit__formats">
                <div>
                  <strong>
                    <BadgeCheck size={14} /> LRC timestamps — exact sync
                  </strong>
                  <code>[00:12.40] Line text</code>
                  <span>Every line gets its own moment, like classic karaoke.</span>
                </div>
                <div>
                  <strong>
                    <BadgeCheck size={14} /> SRT subtitles — exact sync
                  </strong>
                  <code>00:00:12,400 --&gt; 00:00:16,900</code>
                  <span>Timestamps carry over automatically.</span>
                </div>
                <div>
                  <strong>
                    <Clock3 size={14} /> Plain text — auto-timed
                  </strong>
                  <code>First line{"\n"}Second line</code>
                  <span>Lines are spread evenly across {formatTime(track.duration)}. Good for quick sing-alongs.</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="modal__foot">
          {tab === "edit" ? (
            <>
              <span className="modal__foot-note">
                <Info size={13} /> Changes are saved to this song on your Mac.
              </span>
              <div className="modal__foot-actions">
                <button type="button" className="soft-btn" onClick={onClose}>
                  Cancel
                </button>
                <button type="button" className="gradient-btn" onClick={() => void savePasted()} disabled={saving}>
                  {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
                  {saving ? "Saving…" : text.trim() ? "Save lyrics" : "Clear lyrics"}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="modal__foot-note">
                <Info size={13} /> Lyrics are fetched from LRCLIB and stored locally with the song.
              </span>
              <div className="modal__foot-actions">
                <button type="button" className="soft-btn" onClick={onClose}>
                  Close
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
