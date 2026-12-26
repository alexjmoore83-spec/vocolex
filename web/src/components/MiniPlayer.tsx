import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import Waveform from "./Waveform";
import { clamp, cn, formatTime } from "../lib/format";

interface Props {
  src: string;
  wave: number[];
  tone?: "original" | "instrumental" | "vocals" | "mix";
  bars?: number;
  className?: string;
  onEnded?: () => void;
  autoPlay?: boolean;
  compact?: boolean;
}

export default function MiniPlayer({ src, wave, tone = "mix", bars = 56, className = "", onEnded, autoPlay = false, compact = false }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.pause();
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    try {
      a.load();
      if (autoPlay) {
        a.play().then(() => setPlaying(true)).catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
    return () => {
      a.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      if (a.ended || (duration > 0 && a.currentTime >= duration - 0.05)) {
        a.currentTime = 0;
        setCurrent(0);
      }
      a.play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    } else {
      a.pause();
    }
  };

  const dur = duration || 0;
  const progress = dur > 0 ? clamp(current / dur, 0, 1) : 0;

  return (
    <div className={cn("mini-player", className)}>
      <button type="button" className="mini-player__btn" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />}
      </button>
      <div className="mini-player__wave">
        <Waveform
          wave={wave}
          progress={progress}
          bars={bars}
          height={34}
          compact={compact}
          tone={tone}
          onSeek={(f) => {
            const a = audioRef.current;
            if (!a || !dur) return;
            a.currentTime = f * dur;
            setCurrent(f * dur);
          }}
        />
      </div>
      <span className="mini-player__time">
        {formatTime(current)} / {formatTime(dur)}
      </span>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        onEnded={() => {
          setPlaying(false);
          onEnded?.();
        }}
      />
    </div>
  );
}
