import { AudioLines, CircleStop, Download, ExternalLink, Headphones, Loader2, Mic, MicVocal, RotateCcw, Sparkles, Volume2 } from "lucide-react";
import type { Mix, Track } from "../types";
import type { StudioPlayer } from "../hooks/useStudioPlayer";
import type { KaraokeRecorder } from "../hooks/useKaraokeRecorder";
import MiniPlayer from "./MiniPlayer";
import { cn, formatTime } from "../lib/format";

interface Props {
  track: Track;
  player: StudioPlayer;
  recorder: KaraokeRecorder;
  vocalGainDb: number;
  instGainDb: number;
  onVocalGain: (v: number) => void;
  onInstGain: (v: number) => void;
  onSeparate: () => void;
  onOpenMixes: () => void;
}

export default function RecordTab({
  track,
  player,
  recorder,
  vocalGainDb,
  instGainDb,
  onVocalGain,
  onInstGain,
  onSeparate,
  onOpenMixes,
}: Props) {
  const { phase, countdownLabel, elapsed, levels, level, result, error, uploadProgress } = recorder;
  const needsStems = !track.has_instrumental;
  const recording = phase === "recording";
  const counting = phase === "countdown" || phase === "arming";

  return (
    <div className="panel-tab">
      {needsStems ? (
        <div className="side-cta">
          <div className="side-cta__art side-cta__art--pink">
            <Sparkles size={22} />
          </div>
          <h3>One quick step first</h3>
          <p>
            To sing karaoke we need the instrumental — remove <strong>{track.artist}</strong>'s vocal from “{track.title}” and
            you're on.
          </p>
          <button type="button" className="gradient-btn gradient-btn--full" onClick={onSeparate}>
            <Sparkles size={16} /> Remove singer's voice
          </button>
          <span className="side-cta__note">Takes a few seconds on this Mac.</span>
        </div>
      ) : (
        <>
          <div className="panel-intro">
            <span className="panel-intro__icon panel-intro__icon--pink">
              <MicVocal size={17} />
            </span>
            <div>
              <h3>Karaoke take</h3>
              <p>Sing over the instrumental. We'll record your mic and mix it with the music.</p>
            </div>
          </div>

          {counting && (
            <div className="countdown-card" role="status" aria-live="assertive">
              <span className="countdown-card__ring" aria-hidden="true" />
              <p>Get ready…</p>
              <strong key={countdownLabel}>{countdownLabel ?? "…"}</strong>
              <span>The song starts from the top right after the countdown.</span>
              <button type="button" className="soft-btn soft-btn--sm" onClick={recorder.cancelCountdown}>
                Cancel
              </button>
            </div>
          )}

          {recording && (
            <div className="rec-live" role="status" aria-live="polite">
              <div className="rec-live__head">
                <span className="rec-dot" />
                <strong>Recording your voice</strong>
                <span className="rec-live__time">{formatTime(elapsed, true)}</span>
              </div>
              <div className="rec-live__meter" aria-hidden="true">
                {levels.length === 0 && <span className="rec-live__hint">Waiting for your voice…</span>}
                {levels.map((v, i) => (
                  <i key={i} style={{ height: `${Math.max(8, v * 100)}%`, opacity: 0.45 + (i / Math.max(1, levels.length)) * 0.55 }} />
                ))}
              </div>
              <div className="rec-live__vol">
                <Volume2 size={14} />
                <div className="level-bar">
                  <span style={{ width: `${Math.round(level * 100)}%` }} />
                </div>
                <span>{level < 0.06 ? "a little louder?" : level > 0.92 ? "watch the peaks" : "sounding good"}</span>
              </div>
              <button type="button" className="stop-btn" onClick={recorder.stop}>
                <CircleStop size={18} /> Stop &amp; mix my take
              </button>
              <p className="rec-live__tip">Use headphones so the instrumental doesn't bleed into your mic.</p>
            </div>
          )}

          {phase === "processing" && (
            <div className="processing-card" role="status" aria-live="polite">
              <Loader2 size={26} className="spin" />
              <strong>Mixing your voice with the music…</strong>
              <span>Uploading take · {uploadProgress}%</span>
              <div className="progress-line progress-line--lg">
                <span style={{ width: `${Math.max(5, uploadProgress)}%` }} />
              </div>
            </div>
          )}

          {error && phase === "idle" && (
            <div className="inline-error" role="alert">
              {error}
            </div>
          )}

          {phase === "idle" && result && (
            <div className="result-card">
              <div className="result-card__head">
                <span className="result-card__badge">
                  <Sparkles size={14} /> Take saved
                </span>
                <strong>{result.title}</strong>
                <span>
                  {result.duration ? `${Math.round(result.duration)}s` : ""} · in My Mixes
                </span>
              </div>
              <MiniPlayer src={`${result.audio_url}?t=${encodeURIComponent(result.created_at)}`} wave={result.wave} tone="mix" bars={42} autoPlay />
              <div className="result-card__actions">
                <a className="gradient-btn gradient-btn--sm" href={`${result.download_url}?format=mp3`} download>
                  <Download size={14} /> Download MP3
                </a>
                <button type="button" className="soft-btn soft-btn--sm" onClick={onOpenMixes}>
                  <ExternalLink size={14} /> My Mixes
                </button>
              </div>
            </div>
          )}

          {phase === "idle" && (
            <>
              <div className="slider-row">
                <div className="slider-row__label">
                  <span>Mic volume</span>
                  <strong>{vocalGainDb > 0 ? `+${vocalGainDb}` : vocalGainDb} dB</strong>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={vocalGainDb}
                  onChange={(e) => onVocalGain(Number(e.target.value))}
                  className="range"
                  style={{ ["--val" as string]: `${((vocalGainDb + 12) / 24) * 100}%` }}
                />
              </div>
              <div className="slider-row">
                <div className="slider-row__label">
                  <span>Instrumental volume</span>
                  <strong>{instGainDb > 0 ? `+${instGainDb}` : instGainDb} dB</strong>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={6}
                  step={0.5}
                  value={instGainDb}
                  onChange={(e) => onInstGain(Number(e.target.value))}
                  className="range"
                  style={{ ["--val" as string]: `${((instGainDb + 12) / 18) * 100}%` }}
                />
              </div>

              <button
                type="button"
                className="gradient-btn gradient-btn--full gradient-btn--lg"
                onClick={() => void recorder.start({ vocalGainDb, instGainDb })}
                disabled={player.isBuffering && !track.has_instrumental}
              >
                {result ? <RotateCcw size={17} /> : <Mic size={17} />}
                {result ? "Record another take" : "Start karaoke take"}
              </button>

              <ul className="tips-list">
                <li>
                  <Headphones size={14} /> Headphones help — otherwise the instrumental can leak into your recording.
                </li>
                <li>
                  <AudioLines size={14} /> The instrumental plays from the top after a 3·2·1 countdown and stops by itself at the end.
                </li>
                <li>
                  <Mic size={14} /> Your browser will ask for microphone access the first time. Nothing leaves this Mac.
                </li>
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
