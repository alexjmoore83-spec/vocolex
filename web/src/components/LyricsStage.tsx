import { Clock3, Expand, FileText, Loader2, Pencil, Search, Sparkles } from "lucide-react";
import type { Track } from "../types";
import { clamp, cn, formatTime, lyricPosition } from "../lib/format";

interface Props {
  track: Track;
  currentTime: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  onEdit: () => void;
  onAutoFind: () => void;
  finding: boolean;
  onOpenKaraoke: () => void;
}

export default function LyricsStage({
  track,
  currentTime,
  isPlaying,
  onSeek,
  onEdit,
  onAutoFind,
  finding,
  onOpenKaraoke,
}: Props) {
  const lines = track.lyrics;
  const { activeIndex, upcomingIndex } = lyricPosition(lines, currentTime);
  const hasLines = lines.length > 0;

  const centerIndex = activeIndex !== null ? activeIndex : upcomingIndex;
  const prevLine = centerIndex > 0 ? lines[centerIndex - 1] : null;
  const centerLine = centerIndex >= 0 ? lines[centerIndex] : null;
  const nextLine = centerIndex >= 0 && centerIndex + 1 < lines.length ? lines[centerIndex + 1] : null;
  const isActive = activeIndex !== null;
  const lineProgress = centerLine && isActive ? clamp((currentTime - centerLine.start) / Math.max(0.2, centerLine.end - centerLine.start), 0, 1) : 0;
  const introLeft = hasLines && currentTime < lines[0].start ? Math.max(0, lines[0].start - currentTime) : 0;
  const sourceShort = (track.lyrics_source || "Custom lyrics").replace("LRCLIB · ", "");

  return (
    <section className="card lyrics-card">
      <div className="card__head lyrics-card__head">
        <div className="card__title">
          <span className="card__title-icon card__title-icon--pink">
            <Sparkles size={17} />
          </span>
          <div>
            <h2>Lyrics</h2>
            <p>
              {hasLines ? (
                <>
                  {track.lyrics_synced ? "Synced line by line" : "Auto-timed from plain lyrics"} · {lines.length} lines
                </>
              ) : (
                "Let's add the words to your song"
              )}
            </p>
          </div>
        </div>
        <div className="lyrics-card__tools">
          {hasLines && (
            <span className={cn("pill", track.lyrics_synced ? "pill--mint" : "pill--lemon")} title={sourceShort}>
              <span className="pill__dot" />
              {track.lyrics_synced ? "Synced" : "Auto-timed"}
            </span>
          )}
          <button type="button" className="soft-btn soft-btn--sm" onClick={onEdit} title="Edit or paste lyrics">
            <Pencil size={14} />
            <span>Edit</span>
          </button>
          <button
            type="button"
            className="soft-btn soft-btn--sm"
            onClick={onAutoFind}
            disabled={finding}
            title="Find lyrics on LRCLIB"
          >
            {finding ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
            <span>{hasLines ? "Refind" : "Find"}</span>
          </button>
          {hasLines && (
            <button type="button" className="gradient-btn gradient-btn--sm" onClick={onOpenKaraoke} title="Open full-screen karaoke">
              <Expand size={14} />
              <span>Karaoke mode</span>
            </button>
          )}
        </div>
      </div>

      {hasLines ? (
        <>
          <div className={cn("lyrics-stage", isPlaying && "is-playing")}>
            <div className="lyrics-stage__glow" aria-hidden="true" />
            <button
              type="button"
              className={cn("lyric-line lyric-line--side lyric-line--prev", !prevLine && "is-empty")}
              onClick={() => prevLine && onSeek(prevLine.start)}
              disabled={!prevLine}
              tabIndex={prevLine ? 0 : -1}
            >
              {prevLine ? prevLine.text : "\u00A0"}
            </button>

            {centerLine ? (
              <div
                key={`${centerIndex}-${isActive ? "active" : "next"}`}
                className={cn("lyric-line lyric-line--center", isActive ? "is-active" : "is-upnext")}
                onClick={() => onSeek(centerLine.start)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSeek(centerLine.start);
                  }
                }}
              >
                {!isActive && (
                  <span className="lyric-line__tag">
                    <Clock3 size={12} /> {isPlaying ? "Up next" : "Ready when you are"}
                  </span>
                )}
                <span className="lyric-line__text">{centerLine.text}</span>
                {isActive && (
                  <span className="lyric-line__progress" aria-hidden="true">
                    <i style={{ width: `${lineProgress * 100}%` }} />
                  </span>
                )}
              </div>
            ) : (
              <div className="lyric-line lyric-line--center is-upnext">
                <span className="lyric-line__text">Instrumental ✨</span>
              </div>
            )}

            <button
              type="button"
              className={cn("lyric-line lyric-line--side lyric-line--next", !nextLine && "is-empty")}
              onClick={() => nextLine && onSeek(nextLine.start)}
              disabled={!nextLine}
              tabIndex={nextLine ? 0 : -1}
            >
              {nextLine ? nextLine.text : "Final note ✦"}
            </button>
          </div>

          <div className="lyrics-card__foot">
            <span className="lyrics-card__source" title={track.lyrics_source || "Custom lyrics"}>
              <FileText size={13} />
              {sourceShort}
            </span>
            <span className="lyrics-card__foot-mid">
              {introLeft > 1 && currentTime < lines[0].start ? (
                <span className="lyrics-card__intro">
                  <span className="equalizer equalizer--sm" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  Intro · first line in {formatTime(introLeft)}
                </span>
              ) : (
                <span>Tap a line to jump there</span>
              )}
            </span>
            <span className="lyrics-card__count">
              {centerIndex + 1} / {lines.length}
            </span>
          </div>
        </>
      ) : (
        <div className="lyrics-empty">
          <div className="lyrics-empty__art" aria-hidden="true">
            <span className="lyrics-empty__disc" />
            <span className="lyrics-empty__note lyrics-empty__note--a">♪</span>
            <span className="lyrics-empty__note lyrics-empty__note--b">♫</span>
            <span className="lyrics-empty__bubble">no words yet</span>
          </div>
          <h3>No lyrics on the page yet</h3>
          <p>
            Let Vocolex look for a synced match for <strong>“{track.title}”</strong>, or paste your own lyrics and we'll
            time them to the song.
          </p>
          <div className="lyrics-empty__actions">
            <button type="button" className="gradient-btn" onClick={onAutoFind} disabled={finding}>
              {finding ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
              {finding ? "Searching LRCLIB…" : "Find lyrics for me"}
            </button>
            <button type="button" className="soft-btn" onClick={onEdit}>
              <Pencil size={15} />
              Paste lyrics
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
