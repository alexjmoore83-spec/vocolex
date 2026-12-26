import { useEffect } from "react";
import { Mic2, Music2, Pause, Piano, Play, RotateCcw, RotateCw, X } from "lucide-react";
import type { Track, Variant } from "../types";
import type { StudioPlayer } from "../hooks/useStudioPlayer";
import CoverArt from "./CoverArt";
import { clamp, cn, formatTime, lyricPosition } from "../lib/format";

interface Props {
  track: Track;
  player: StudioPlayer;
  onClose: () => void;
}

const SEED_BG: Record<number, [string, string, string]> = {
  0: ["#FF6FB5", "#A574FF", "#3B1E8F"],
  1: ["#FFB067", "#FF7C9C", "#6B2A7A"],
  2: ["#FF5CA8", "#8B7BFF", "#2F3FBF"],
  3: ["#4FD8C8", "#5A9BFF", "#3E3BB8"],
  4: ["#C084FF", "#8755F0", "#3F1C7A"],
  5: ["#4F86F7", "#8C6DFF", "#2A1B77"],
};

export default function KaraokeModal({ track, player, onClose }: Props) {
  const lines = track.lyrics;
  const { activeIndex, upcomingIndex } = lyricPosition(lines, player.currentTime);
  const centerIndex = activeIndex !== null ? activeIndex : upcomingIndex;
  const prev = centerIndex > 0 ? lines[centerIndex - 1] : null;
  const center = centerIndex >= 0 ? lines[centerIndex] : null;
  const next = centerIndex >= 0 && centerIndex + 1 < lines.length ? lines[centerIndex + 1] : null;
  const isActive = activeIndex !== null;
  const dur = player.duration || track.duration || 1;
  const progress = clamp(player.currentTime / dur, 0, 1);
  const lineProgress = center && isActive ? clamp((player.currentTime - center.start) / Math.max(0.2, center.end - center.start), 0, 1) : 0;
  const introLeft = lines.length && player.currentTime < lines[0].start ? lines[0].start - player.currentTime : 0;
  const [c1, c2, c3] = SEED_BG[((track.cover_seed % 6) + 6) % 6];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      if (e.key === " ") {
        e.preventDefault();
        player.togglePlay();
      } else if (e.key === "ArrowRight") {
        player.skip(5);
      } else if (e.key === "ArrowLeft") {
        player.skip(-5);
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, player]);

  const variants: Array<{ id: Variant; label: string; icon: typeof Music2 }> = [
    { id: "instrumental", label: "Instrumental", icon: Piano },
    { id: "original", label: "Original", icon: Music2 },
    { id: "vocals", label: "Acapella", icon: Mic2 },
  ];

  return (
    <div
      className="karaoke-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Karaoke mode for ${track.title}`}
      style={{ background: `linear-gradient(150deg, ${c1} 0%, ${c2} 48%, ${c3} 100%)` }}
    >
      <span className="karaoke-overlay__blob karaoke-overlay__blob--a" aria-hidden="true" />
      <span className="karaoke-overlay__blob karaoke-overlay__blob--b" aria-hidden="true" />
      <span className="karaoke-overlay__noise" aria-hidden="true" />

      <header className="karaoke__top">
        <div className="karaoke__song">
          <CoverArt seed={track.cover_seed} title={track.title} size={52} rounded={16} />
          <div>
            <strong>{track.title}</strong>
            <span>{track.artist}</span>
          </div>
        </div>
        <div className="karaoke__top-right">
          <span className="karaoke__badge">{track.lyrics_synced ? "Synced karaoke" : "Auto-timed karaoke"}</span>
          <button type="button" className="karaoke__close" onClick={onClose} aria-label="Exit karaoke mode">
            <X size={20} />
          </button>
        </div>
      </header>

      <main className="karaoke__stage">
        {lines.length === 0 ? (
          <div className="karaoke__no-lyrics">
            <h2>Instrumental karaoke</h2>
            <p>This song doesn't have lyrics yet. Close karaoke mode and add lyrics in the Studio to see them here.</p>
          </div>
        ) : (
          <>
            <p className={cn("karaoke__line karaoke__line--prev", !prev && "is-empty")}>{prev ? prev.text : "\u00A0"}</p>
            <div className="karaoke__current">
              {!isActive && center && (
                <span className="karaoke__upnext">
                  {introLeft > 0.6 ? (
                    <>
                      Get ready… first line in <strong>{Math.ceil(introLeft)}</strong>
                    </>
                  ) : player.isPlaying ? (
                    "Up next…"
                  ) : (
                    "Ready when you are"
                  )}
                </span>
              )}
              {center ? (
                <h2 key={centerIndex} className={cn("karaoke__line karaoke__line--now", isActive && "is-active")}>
                  {center.text}
                </h2>
              ) : (
                <h2 className="karaoke__line karaoke__line--now is-instrumental">Instrumental ✨</h2>
              )}
              {isActive && center && (
                <div className="karaoke__line-progress" aria-hidden="true">
                  <span style={{ width: `${lineProgress * 100}%` }} />
                </div>
              )}
            </div>
            <p className={cn("karaoke__line karaoke__line--next", !next && "is-empty")}>{next ? next.text : "Final note ✦"}</p>
          </>
        )}
      </main>

      <footer className="karaoke__controls">
        <div className="karaoke__seek">
          <span>{formatTime(player.currentTime)}</span>
          <div
            className="karaoke__bar"
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            tabIndex={0}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              player.seek(clamp((e.clientX - rect.left) / rect.width, 0, 1) * dur);
            }}
          >
            <span style={{ width: `${progress * 100}%` }} />
            <i style={{ left: `${progress * 100}%` }} />
          </div>
          <span>{formatTime(dur)}</span>
        </div>

        <div className="karaoke__buttons">
          <div className="karaoke__variants" role="group" aria-label="Audio version">
            {variants.map((v) => {
              const Icon = v.icon;
              const available = player.availableVariants.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  className={cn("karaoke__variant", player.variant === v.id && "is-active")}
                  disabled={!available}
                  onClick={() => player.setVariant(v.id)}
                >
                  <Icon size={14} /> {v.label}
                </button>
              );
            })}
          </div>

          <div className="karaoke__transport">
            <button type="button" className="karaoke__skip" onClick={() => player.skip(-10)} aria-label="Back 10 seconds">
              <RotateCcw size={21} />
            </button>
            <button type="button" className="karaoke__play" onClick={player.togglePlay} aria-label={player.isPlaying ? "Pause" : "Play"}>
              {player.isPlaying ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" style={{ marginLeft: 4 }} />}
            </button>
            <button type="button" className="karaoke__skip" onClick={() => player.skip(10)} aria-label="Forward 10 seconds">
              <RotateCw size={21} />
            </button>
          </div>

          <span className="karaoke__hint">Space to play · ← → to skip · Esc to exit</span>
        </div>
      </footer>
    </div>
  );
}
