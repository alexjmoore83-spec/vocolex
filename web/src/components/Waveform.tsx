import { useMemo, useRef, useState } from "react";
import { clamp, cn } from "../lib/format";

function resample(wave: number[], bars: number): number[] {
  if (!wave.length) return Array.from({ length: bars }, (_, i) => 0.22 + 0.32 * Math.abs(Math.sin(i * 0.7)));
  if (wave.length === bars) return wave;
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const a = Math.floor((i / bars) * wave.length);
    const b = Math.max(a + 1, Math.floor(((i + 1) / bars) * wave.length));
    let sum = 0;
    let count = 0;
    for (let j = a; j < b && j < wave.length; j++) {
      sum += wave[j];
      count += 1;
    }
    out.push(count ? sum / count : 0);
  }
  return out;
}

interface Props {
  wave: number[];
  progress: number;
  onSeek?: (fraction: number) => void;
  bars?: number;
  height?: number;
  interactive?: boolean;
  tone?: "original" | "instrumental" | "vocals" | "mix";
  className?: string;
  compact?: boolean;
}

export default function Waveform({
  wave,
  progress,
  onSeek,
  bars = 92,
  height = 68,
  interactive = true,
  tone = "original",
  className = "",
  compact = false,
}: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const values = useMemo(() => resample(wave, bars), [wave, bars]);
  const pct = clamp(progress, 0, 1) * 100;

  const seekAt = (clientX: number) => {
    if (!ref.current || !onSeek) return;
    const rect = ref.current.getBoundingClientRect();
    onSeek(clamp((clientX - rect.left) / rect.width, 0, 1));
  };

  return (
    <div
      ref={ref}
      className={cn("waveform", compact && "waveform--compact", className)}
      style={{ height }}
      role={interactive ? "slider" : undefined}
      aria-label={interactive ? "Seek in track" : undefined}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      tabIndex={interactive ? 0 : -1}
      onKeyDown={(e) => {
        if (!interactive || !onSeek) return;
        if (e.key === "ArrowRight") onSeek(clamp(progress + 0.03, 0, 1));
        if (e.key === "ArrowLeft") onSeek(clamp(progress - 0.03, 0, 1));
      }}
      onPointerDown={(e) => {
        if (!interactive) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        seekAt(e.clientX);
      }}
      onPointerMove={(e) => {
        if (interactive && dragging) seekAt(e.clientX);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      <div className={cn("waveform__bars", `waveform__bars--${tone}`)}>
        {values.map((v, i) => {
          const h = Math.max(compact ? 14 : 9, Math.round(Math.pow(clamp(v, 0, 1), 0.82) * 100));
          const played = (i + 0.5) / bars <= progress;
          return (
            <span
              key={i}
              className={cn("waveform__bar", played && "is-played")}
              style={{ height: `${h}%`, transitionDelay: `${Math.min(i, 20) * 4}ms` }}
            />
          );
        })}
      </div>
      {interactive && (
        <>
          <span className="waveform__cursor" style={{ left: `${pct}%` }} aria-hidden="true" />
          <span className="waveform__handle" style={{ left: `${pct}%` }} aria-hidden="true">
            <span />
          </span>
        </>
      )}
    </div>
  );
}
