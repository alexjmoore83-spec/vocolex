import type { LyricLine, MixKind } from "../types";

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatTime(seconds: number, withTenths = false): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (withTenths) {
    const tenths = Math.floor((safe * 10) % 10);
    return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatDurationLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return s ? `${m}m ${s}s` : `${m}m`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today · ${time}`;
  if (yesterday) return `Yesterday · ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} · ${time}`;
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late, superstar";
  if (h < 12) return "Good morning, superstar";
  if (h < 17) return "Good afternoon, superstar";
  return "Good evening, superstar";
}

export const MIX_KIND_LABEL: Record<MixKind, string> = {
  karaoke: "Karaoke take",
  import: "Imported take",
  custom: "Studio mix",
  ai_voice: "My voice",
};

export function mixKindLabel(kind: string): string {
  return (MIX_KIND_LABEL as Record<string, string>)[kind] ?? "Take";
}

/**
 * Find where we are in the lyric timeline.
 * - activeIndex: line currently being sung (null during instrumental gaps)
 * - upcomingIndex: the next line to be sung (active line when one is active)
 */
export function lyricPosition(lines: LyricLine[], t: number): { activeIndex: number | null; upcomingIndex: number } {
  if (!lines.length) return { activeIndex: null, upcomingIndex: -1 };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (t >= line.start && t < line.end) return { activeIndex: i, upcomingIndex: i };
    if (t < line.start) return { activeIndex: null, upcomingIndex: i };
  }
  return { activeIndex: null, upcomingIndex: lines.length - 1 };
}

export function buildLrc(lines: LyricLine[]): string {
  return lines
    .map((line) => {
      const m = Math.floor(line.start / 60);
      const s = line.start - m * 60;
      return `[${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}]${line.text.replace(/\n/g, " / ")}`;
    })
    .join("\n");
}

export function waveForMix(wave: number[] | null | undefined, fallback?: number[]): number[] {
  if (wave && wave.length) return wave;
  if (fallback && fallback.length) return fallback;
  return Array.from({ length: 48 }, (_, i) => 0.25 + 0.5 * Math.abs(Math.sin(i * 0.45)));
}
