import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Track, Variant } from "../types";
import { clamp } from "../lib/format";

interface PendingLoad {
  time: number;
  play: boolean;
}

export interface StudioPlayer {
  track: Track | null;
  variant: Variant;
  availableVariants: Variant[];
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  endedTick: number;
  selectTrack: (trackId: string, opts?: { autoplay?: boolean; variant?: Variant }) => void;
  setVariant: (variant: Variant, opts?: { autoplay?: boolean }) => void;
  togglePlay: () => void;
  playFromStart: () => Promise<boolean>;
  pause: () => void;
  seek: (time: number) => void;
  skip: (delta: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
}

function availFor(track: Track | null): Variant[] {
  const out: Variant[] = ["original"];
  if (track?.instrumental_url) out.push("instrumental");
  if (track?.vocals_url) out.push("vocals");
  return out;
}

function srcFor(track: Track | null, variant: Variant): string {
  if (!track) return "";
  if (variant === "instrumental" && track.instrumental_url) {
    return `${track.instrumental_url}&v=${encodeURIComponent(track.separated_at ?? "1")}`;
  }
  if (variant === "vocals" && track.vocals_url) {
    return `${track.vocals_url}&v=${encodeURIComponent(track.separated_at ?? "1")}`;
  }
  return `${track.original_url}&v=${encodeURIComponent(track.created_at)}`;
}

export function useStudioPlayer(
  tracks: Track[],
  onError?: (message: string) => void,
): StudioPlayer {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current && typeof Audio !== "undefined") {
    const a = new Audio();
    a.preload = "metadata";
    audioRef.current = a;
  }
  const pendingRef = useRef<PendingLoad | null>(null);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [variantState, setVariantState] = useState<Variant>("original");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [endedTick, setEndedTick] = useState(0);
  const errorCb = useRef(onError);
  errorCb.current = onError;

  const track = useMemo(() => tracks.find((t) => t.id === trackId) ?? null, [tracks, trackId]);
  const availableVariants = useMemo(() => availFor(track), [track]);
  const variant: Variant = availableVariants.includes(variantState) ? variantState : "original";
  const resolvedSrc = srcFor(track, variant);

  // Keep the selected track valid when tracks load, change or get deleted.
  useEffect(() => {
    const a = audioRef.current;
    if (!tracks.length) {
      if (trackId !== null) {
        pendingRef.current = null;
        a?.pause();
        if (a) a.removeAttribute("src");
        setTrackId(null);
        setVariantState("original");
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
      }
      return;
    }
    if (!trackId || !tracks.some((t) => t.id === trackId)) {
      const first = tracks[0];
      pendingRef.current = { time: 0, play: false };
      setTrackId(first.id);
      const avail = availFor(first);
      setVariantState((v) => (avail.includes(v) ? v : "original"));
      setCurrentTime(0);
      setDuration(first.duration);
    }
  }, [tracks, trackId]);

  // Attach audio element listeners once.
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onPlay = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      setIsPlaying(false);
      setEndedTick((x) => x + 1);
    };
    const onMeta = () => {
      if (Number.isFinite(a.duration) && a.duration > 0) setDuration(a.duration);
      setIsBuffering(false);
    };
    const onWaiting = () => setIsBuffering(true);
    const onPlaying = () => setIsBuffering(false);
    const onError = () => {
      if (!a.src) return;
      setIsBuffering(false);
      setIsPlaying(false);
      errorCb.current?.("This audio couldn't be loaded. Try refreshing the track.");
    };
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("ended", onEnded);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("durationchange", onMeta);
    a.addEventListener("waiting", onWaiting);
    a.addEventListener("playing", onPlaying);
    a.addEventListener("error", onError);
    return () => {
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("ended", onEnded);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("durationchange", onMeta);
      a.removeEventListener("waiting", onWaiting);
      a.removeEventListener("playing", onPlaying);
      a.removeEventListener("error", onError);
    };
  }, []);

  // Smooth-ish clock for karaoke highlighting/waveform; reading the element keeps it accurate.
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      const a = audioRef.current;
      if (a) setCurrentTime(a.currentTime);
    }, 90);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  // Volume / mute
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.volume = volume;
    a.muted = muted;
  }, [volume, muted]);

  // Swap sources while keeping position/intent.
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!resolvedSrc) return;
    const pending = pendingRef.current;
    pendingRef.current = null;
    const targetTime = pending ? pending.time : Number.isFinite(a.currentTime) ? a.currentTime : 0;
    const shouldPlay = pending ? pending.play : !a.paused;
    let cancelled = false;
    setIsBuffering(true);
    a.src = resolvedSrc;
    a.load();
    const onReady = () => {
      if (cancelled) return;
      const max = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : targetTime;
      try {
        a.currentTime = clamp(targetTime, 0, Math.max(0, max - 0.03));
      } catch {
        /* setting currentTime before metadata is best-effort */
      }
      setCurrentTime(clamp(targetTime, 0, max));
      if (shouldPlay) {
        a.play().catch(() => {
          setIsPlaying(false);
          setIsBuffering(false);
        });
      } else {
        setIsBuffering(false);
      }
    };
    a.addEventListener("loadedmetadata", onReady, { once: true });
    // local files can occasionally be ready before the listener is attached
    if (a.readyState >= 1) onReady();
    return () => {
      cancelled = true;
      a.removeEventListener("loadedmetadata", onReady);
    };
  }, [resolvedSrc]);

  // Stop sound when the Studio unmounts? The hook lives at App level so music can continue across pages.

  const selectTrack = useCallback(
    (nextId: string, opts?: { autoplay?: boolean; variant?: Variant }) => {
      const a = audioRef.current;
      const next = tracks.find((t) => t.id === nextId);
      if (!a || !next) return;
      const playingNow = !a.paused;
      const avail = availFor(next);
      let nextVariant: Variant = opts?.variant && avail.includes(opts.variant) ? opts.variant : "original";
      if (!opts?.variant) {
        if (variant !== "original" && avail.includes(variant)) nextVariant = variant;
        else nextVariant = "original";
      }
      const shouldPlay = opts?.autoplay ?? playingNow;
      if (nextId === trackId && nextVariant === variant) {
        // Same song, same version: jump back to the top when "play" intent is explicit.
        if (opts?.autoplay) {
          try {
            a.currentTime = 0;
          } catch {
            /* ignore */
          }
          setCurrentTime(0);
          a.play().catch(() => setIsPlaying(false));
        } else if (!playingNow) {
          try {
            a.currentTime = 0;
          } catch {
            /* ignore */
          }
          setCurrentTime(0);
        } else if (opts?.autoplay === false) {
          a.pause();
          try {
            a.currentTime = 0;
          } catch {
            /* ignore */
          }
          setCurrentTime(0);
        }
        return;
      }
      pendingRef.current = { time: 0, play: shouldPlay };
      setTrackId(nextId);
      setVariantState(nextVariant);
      setCurrentTime(0);
      setDuration(next.duration);
    },
    [tracks, trackId, variant],
  );

  const setVariant = useCallback(
    (next: Variant, opts?: { autoplay?: boolean }) => {
      const a = audioRef.current;
      if (!a || !track) return;
      if (!availableVariants.includes(next)) return;
      if (next === variant) {
        if (opts?.autoplay && a.paused) a.play().catch(() => setIsPlaying(false));
        return;
      }
      const playingNow = !a.paused;
      pendingRef.current = {
        time: Number.isFinite(a.currentTime) ? a.currentTime : 0,
        play: opts?.autoplay ?? playingNow,
      };
      setVariantState(next);
    },
    [track, variant, availableVariants],
  );

  const togglePlay = useCallback(() => {
    const a = audioRef.current;
    if (!a || !track) return;
    if (a.paused) {
      if (a.ended || a.currentTime >= duration - 0.06) {
        try {
          a.currentTime = 0;
        } catch {
          /* ignore */
        }
        setCurrentTime(0);
      }
      a.play().catch((err) => {
        if (err?.name !== "AbortError") errorCb.current?.("Playback was blocked. Tap play once more.");
      });
    } else {
      a.pause();
    }
  }, [track, duration]);

  const playFromStart = useCallback(async (): Promise<boolean> => {
    const a = audioRef.current;
    if (!a || !track) return false;
    try {
      a.pause();
      a.currentTime = 0;
    } catch {
      /* ignore */
    }
    setCurrentTime(0);
    try {
      await a.play();
      return true;
    } catch (err) {
      console.warn("playFromStart failed", err);
      errorCb.current?.("Playback was blocked by the browser. Tap play, then record again.");
      return false;
    }
  }, [track]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const seek = useCallback(
    (time: number) => {
      const a = audioRef.current;
      if (!a) return;
      const max = Number.isFinite(duration) && duration > 0 ? duration : a.duration || time;
      const t = clamp(time, 0, Math.max(0, max - 0.02));
      try {
        a.currentTime = t;
      } catch {
        return;
      }
      setCurrentTime(t);
    },
    [duration],
  );

  const skip = useCallback(
    (delta: number) => {
      const a = audioRef.current;
      const base = a ? a.currentTime : currentTime;
      seek(base + delta);
    },
    [seek, currentTime],
  );

  const setVolume = useCallback((v: number) => {
    setVolumeState(clamp(v, 0, 1));
    if (v > 0) setMuted(false);
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  return {
    track,
    variant,
    availableVariants,
    isPlaying,
    isBuffering,
    currentTime,
    duration: duration || track?.duration || 0,
    volume,
    muted,
    endedTick,
    selectTrack,
    setVariant,
    togglePlay,
    playFromStart,
    pause,
    seek,
    skip,
    setVolume,
    toggleMute,
  };
}
