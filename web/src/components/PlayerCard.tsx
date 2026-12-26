import {
  BadgeCheck,
  Heart,
  Loader2,
  Mic2,
  Music2,
  Pause,
  Piano,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { Job, Variant } from "../types";
import type { StudioPlayer } from "../hooks/useStudioPlayer";
import CoverArt from "./CoverArt";
import Waveform from "./Waveform";
import { cn, formatTime } from "../lib/format";

interface Props {
  player: StudioPlayer;
  onSeparate: (force?: boolean) => void;
  separationJob: Job | null;
}

const VARIANTS: Array<{ id: Variant; label: string; short: string; icon: typeof Music2 }> = [
  { id: "original", label: "Original", short: "Original", icon: Music2 },
  { id: "instrumental", label: "Instrumental", short: "Instrumental", icon: Piano },
  { id: "vocals", label: "Acapella", short: "Vocals", icon: Mic2 },
];

export default function PlayerCard({ player, onSeparate, separationJob }: Props) {
  const { track, variant, isPlaying, isBuffering, currentTime, duration, volume, muted } = player;
  if (!track) {
    return (
      <section className="card player-card player-card--empty">
        <div className="empty-orb">
          <Sparkles size={26} />
        </div>
        <h2>Your stage is waiting</h2>
        <p>Import a song from your device and it will appear here, ready for lyrics and karaoke.</p>
      </section>
    );
  }
  const dur = duration || track.duration || 1;
  const progress = Math.min(1, Math.max(0, currentTime / dur));
  const wave =
    variant === "instrumental" && track.inst_wave.length
      ? track.inst_wave
      : variant === "vocals" && track.vocal_wave.length
        ? track.vocal_wave
        : track.wave;
  const sepActive = !!separationJob && (separationJob.status === "queued" || separationJob.status === "running");
  const sepProgress = separationJob?.progress ?? 0;
  const engineLabel =
    track.separation_engine === "htdemucs"
      ? "AI stems ready"
      : track.separation_engine === "dsp" || track.separation_engine === "dsp-fallback"
        ? "Quick stems ready"
        : track.separation_engine === "studio-reference"
          ? "Instrumental ready"
          : "Instrumental ready";

  return (
    <section className={cn("card player-card", isPlaying && "is-playing")}>
      <span className="player-card__glow player-card__glow--a" aria-hidden="true" />
      <span className="player-card__glow player-card__glow--b" aria-hidden="true" />

      <div className="player__top">
        <div className="player__art">
          <span className={cn("player__vinyl", isPlaying && "is-spinning")} aria-hidden="true">
            <i />
          </span>
          <CoverArt seed={track.cover_seed} title={track.title} size={166} rounded={30} className="player__cover" />
          <button
            type="button"
            className="player__heart"
            aria-label="Add to favourites"
            onClick={(e) => {
              const el = e.currentTarget;
              el.classList.toggle("is-loved");
            }}
          >
            <Heart size={15} fill="currentColor" />
          </button>
        </div>

        <div className="player__meta">
          <div className="player__eyebrow">
            <span className="now-dot" />
            Now playing
            {track.is_demo && <span className="pill pill--peach pill--xs">Vocolex original</span>}
          </div>
          <h2 className="player__title">{track.title}</h2>
          <p className="player__artist">{track.artist}</p>

          <div className="player__badges">
            {track.lyrics.length > 0 ? (
              <span className="pill pill--mint">
                <BadgeCheck size={13} />
                {track.lyrics_synced ? "Synced lyrics" : "Auto-timed lyrics"}
              </span>
            ) : (
              <span className="pill pill--neutral">No lyrics yet</span>
            )}
            {track.has_instrumental ? (
              <span className="pill pill--lilac">
                <Sparkles size={13} />
                {engineLabel}
              </span>
            ) : (
              <span className="pill pill--neutral">Original mix</span>
            )}
            {track.bpm && <span className="pill pill--sky">{track.bpm} BPM</span>}
          </div>

          <div className="player__sep-row">
            {sepActive ? (
              <div className="stem-progress" role="status" aria-live="polite">
                <span className="stem-progress__icon">
                  <Loader2 size={15} className="spin" />
                </span>
                <div className="stem-progress__body">
                  <div className="stem-progress__label">
                    <strong>{separationJob?.stage || "Removing the singer's voice…"}</strong>
                    <span>{Math.round(sepProgress)}%</span>
                  </div>
                  <div className="progress-line progress-line--lg">
                    <span style={{ width: `${Math.max(4, sepProgress)}%` }} />
                  </div>
                </div>
              </div>
            ) : !track.has_instrumental ? (
              <button type="button" className="magic-btn" onClick={() => onSeparate(false)}>
                <Sparkles size={16} />
                Remove singer's voice
                <span className="magic-btn__shine" aria-hidden="true" />
              </button>
            ) : (
              <>
                <span className="stem-ready">
                  <span className="stem-ready__check">
                    <BadgeCheck size={15} />
                  </span>
                  {variant === "original" ? "Instrumental & acapella are ready below" : "You're singing with the singer removed"}
                </span>
                {(track.separation_engine === "dsp" || track.separation_engine === "dsp-fallback") && (
                  <button type="button" className="text-btn" onClick={() => onSeparate(true)}>
                    <Sparkles size={13} /> Re-do with AI stems
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <div className="player__wave">
        <Waveform
          wave={wave}
          progress={progress}
          bars={96}
          height={70}
          tone={variant}
          onSeek={(f) => player.seek(f * dur)}
        />
        <div className="player__times">
          <span className="player__time-now">{formatTime(currentTime)}</span>
          <span className="player__time-hint">
            {variant === "instrumental"
              ? "Instrumental · singer removed"
              : variant === "vocals"
                ? "Isolated vocals · acapella"
                : "Original track · singer included"}
          </span>
          <span>{formatTime(dur)}</span>
        </div>
      </div>

      <div className="player__controls">
        <div className="variant-switch" role="group" aria-label="Audio version">
          {VARIANTS.map((v) => {
            const Icon = v.icon;
            const available = player.availableVariants.includes(v.id);
            return (
              <button
                key={v.id}
                type="button"
                className={cn("variant-switch__btn", variant === v.id && "is-active")}
                disabled={!available}
                aria-pressed={variant === v.id}
                title={available ? `Play ${v.label}` : "Remove the singer's voice first to unlock this"}
                onClick={() => player.setVariant(v.id)}
              >
                <Icon size={15} />
                <span className="variant-switch__long">{v.label}</span>
                <span className="variant-switch__short">{v.short}</span>
              </button>
            );
          })}
        </div>

        <div className="transport">
          <button type="button" className="transport__skip" onClick={() => player.skip(-10)} aria-label="Back 10 seconds">
            <RotateCcw size={20} />
            <span>10</span>
          </button>
          <button
            type="button"
            className="transport__play"
            onClick={player.togglePlay}
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isBuffering ? (
              <Loader2 size={25} className="spin" />
            ) : isPlaying ? (
              <Pause size={25} fill="currentColor" />
            ) : (
              <Play size={25} fill="currentColor" style={{ marginLeft: 3 }} />
            )}
            <span className="transport__play-ring" aria-hidden="true" />
          </button>
          <button type="button" className="transport__skip" onClick={() => player.skip(10)} aria-label="Forward 10 seconds">
            <RotateCw size={20} />
            <span>10</span>
          </button>
        </div>

        <div className="volume">
          <button type="button" className="volume__btn" onClick={player.toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
            {muted || volume === 0 ? <VolumeX size={19} /> : volume < 0.5 ? <Volume1 size={19} /> : <Volume2 size={19} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => player.setVolume(Number(e.target.value))}
            aria-label="Volume"
            className="range range--volume"
            style={{ ["--val" as string]: `${(muted ? 0 : volume) * 100}%` }}
          />
        </div>
      </div>
    </section>
  );
}
