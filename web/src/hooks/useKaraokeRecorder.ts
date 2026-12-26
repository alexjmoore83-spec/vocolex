import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Mix, Track } from "../types";
import type { StudioPlayer } from "./useStudioPlayer";
import { clamp } from "../lib/format";

export type RecPhase = "idle" | "arming" | "countdown" | "recording" | "processing";

export interface KaraokeRecorder {
  phase: RecPhase;
  countdownLabel: string | null;
  elapsed: number;
  levels: number[];
  level: number;
  result: Mix | null;
  error: string | null;
  uploadProgress: number;
  start: (opts: { vocalGainDb: number; instGainDb: number }) => Promise<void>;
  stop: () => void;
  cancelCountdown: () => void;
  resetResult: () => void;
}

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

function extForMime(mime: string): string {
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("ogg")) return "ogg";
  return "webm";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

interface Options {
  player: StudioPlayer;
  track: Track | null;
  onMixCreated: (mix: Mix) => void;
  onError: (message: string) => void;
}

export function useKaraokeRecorder({ player, track, onMixCreated, onError }: Options): KaraokeRecorder {
  const [phase, setPhase] = useState<RecPhase>("idle");
  const [countdownLabel, setCountdownLabel] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState<Mix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const phaseRef = useRef<RecPhase>("idle");
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef<string>("");
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const meterStampRef = useRef<number>(0);
  const smoothedRef = useRef<number>(0);
  const levelsRef = useRef<number[]>([]);
  const cancelledRef = useRef<boolean>(false);
  const optsRef = useRef<{ vocalGainDb: number; instGainDb: number }>({ vocalGainDb: 0, instGainDb: 0 });
  const trackRef = useRef<Track | null>(track);
  trackRef.current = track;
  const playerRef = useRef(player);
  playerRef.current = player;
  const onMixRef = useRef(onMixCreated);
  onMixRef.current = onMixCreated;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const endedTickRef = useRef(player.endedTick);

  const setPhaseBoth = useCallback((p: RecPhase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const cleanupAudioNodes = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      audioCtxRef.current?.close();
    } catch {
      /* ignore */
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const resetMeter = useCallback(() => {
    smoothedRef.current = 0;
    levelsRef.current = [];
    setLevels([]);
    setLevel(0);
  }, []);

  // Called when the MediaRecorder has produced the final blob.
  const finishWithBlob = useCallback(
    async (blob: Blob) => {
      const t = trackRef.current;
      cleanupAudioNodes();
      if (cancelledRef.current || !blob || blob.size < 600 || !t) {
        setPhaseBoth("idle");
        return;
      }
      const mime = mimeRef.current || blob.type || "audio/webm";
      const ext = extForMime(mime);
      setPhaseBoth("processing");
      setUploadProgress(0);
      try {
        const mix = await api.createMix(
          t.id,
          blob,
          `karaoke-take.${ext}`,
          {
            kind: "karaoke",
            vocalGainDb: optsRef.current.vocalGainDb,
            instGainDb: optsRef.current.instGainDb,
            autoAlign: false,
            offsetMs: 0,
          },
          (p) => setUploadProgress(p),
        );
        setResult(mix);
        onMixRef.current(mix);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Couldn't mix that take.";
        setError(message);
        onErrorRef.current(message);
      } finally {
        setPhaseBoth("idle");
        recorderRef.current = null;
      }
    },
    [cleanupAudioNodes, setPhaseBoth],
  );

  // Cleanup if the Studio is closed mid-take.
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      try {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        }
      } catch {
        /* ignore */
      }
      cleanupAudioNodes();
    };
  }, [cleanupAudioNodes]);

  // Stop automatically when the instrumental reaches its final note.
  useEffect(() => {
    if (player.endedTick === endedTickRef.current) return;
    endedTickRef.current = player.endedTick;
    if (phaseRef.current === "recording") {
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      }
      setPhaseBoth("processing");
    }
  }, [player.endedTick, setPhaseBoth]);

  const startMeter = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    const startedAt = performance.now();
    let lastPaint = 0;
    const tick = (now: number) => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const target = clamp(rms * 4.4, 0, 1);
      // fast attack, gentle release
      smoothedRef.current = target > smoothedRef.current ? target : smoothedRef.current * 0.9 + target * 0.1;
      if (now - lastPaint > 70) {
        lastPaint = now;
        const val = Math.round(smoothedRef.current * 100) / 100;
        setLevel(val);
        levelsRef.current = [...levelsRef.current.slice(-41), val];
        setLevels(levelsRef.current);
      }
      const secs = (now - startedAt) / 1000;
      setElapsed(secs);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const start = useCallback(
    async (opts: { vocalGainDb: number; instGainDb: number }) => {
      const p = playerRef.current;
      const t = trackRef.current;
      if (!t || !t.has_instrumental) {
        onErrorRef.current("Remove the singer's voice first so you can sing over the instrumental.");
        return;
      }
      if (phaseRef.current !== "idle") return;
      optsRef.current = opts;
      cancelledRef.current = false;
      setError(null);
      setResult(null);
      setElapsed(0);
      resetMeter();
      setPhaseBoth("arming");
      p.pause();
      if (p.variant !== "instrumental") p.setVariant("instrumental");

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: true,
            autoGainControl: false,
            channelCount: 1,
          },
        });
      } catch (err) {
        console.warn("getUserMedia failed", err);
        setPhaseBoth("idle");
        const message = "Microphone access is needed to record your voice. Allow it in your browser's site settings and try again.";
        setError(message);
        onErrorRef.current(message);
        return;
      }
      if (cancelledRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      streamRef.current = stream;

      // Live level meter
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.55;
        src.connect(analyser);
        analyserRef.current = analyser;
      } catch (err) {
        console.warn("meter setup failed", err);
      }

      // Recorder
      let mime = "";
      for (const candidate of MIME_CANDIDATES) {
        if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(candidate)) {
          mime = candidate;
          break;
        }
      }
      if (typeof MediaRecorder === "undefined") {
        cleanupAudioNodes();
        setPhaseBoth("idle");
        onErrorRef.current("This browser can't record audio. Try Chrome, Edge or Safari.");
        return;
      }
      mimeRef.current = mime;
      chunksRef.current = [];
      const rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 })
        : new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeRef.current || "audio/webm" });
        void finishWithBlob(blob);
      };
      rec.onerror = () => {
        onErrorRef.current("The recorder hit a snag. Let's try that take again.");
        cleanupAudioNodes();
        setPhaseBoth("idle");
      };

      // 3 – 2 – 1 countdown
      setPhaseBoth("countdown");
      setLevels([]);
      for (const label of ["3", "2", "1", "Sing!"]) {
        if (cancelledRef.current) {
          cleanupAudioNodes();
          setCountdownLabel(null);
          setPhaseBoth("idle");
          return;
        }
        setCountdownLabel(label);
        await sleep(label === "Sing!" ? 480 : 720);
      }
      if (cancelledRef.current) {
        cleanupAudioNodes();
        setCountdownLabel(null);
        setPhaseBoth("idle");
        return;
      }
      setCountdownLabel(null);
      // Start rolling right before the instrumental starts from the top.
      try {
        rec.start(250);
      } catch (err) {
        console.warn("recorder.start failed", err);
        cleanupAudioNodes();
        setPhaseBoth("idle");
        onErrorRef.current("Couldn't start recording. Please try again.");
        return;
      }
      setPhaseBoth("recording");
      const started = await p.playFromStart();
      if (!started) {
        cancelledRef.current = true;
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
        cleanupAudioNodes();
        setPhaseBoth("idle");
        return;
      }
      // Use a fresh timestamp that lines up with the audible start; elapsed begins at zero.
      setElapsed(0);
      startMeter();
    },
    [cleanupAudioNodes, finishWithBlob, resetMeter, setPhaseBoth, startMeter],
  );

  const stop = useCallback(() => {
    const ph = phaseRef.current;
    if (ph === "countdown" || ph === "arming") {
      cancelledRef.current = true;
      cleanupAudioNodes();
      setCountdownLabel(null);
      setPhaseBoth("idle");
      return;
    }
    if (ph !== "recording") return;
    const p = playerRef.current;
    p.pause();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
        setPhaseBoth("processing");
      } catch {
        cleanupAudioNodes();
        setPhaseBoth("idle");
      }
    } else {
      cleanupAudioNodes();
      setPhaseBoth("idle");
    }
  }, [cleanupAudioNodes, setPhaseBoth]);

  const cancelCountdown = useCallback(() => {
    if (phaseRef.current === "countdown" || phaseRef.current === "arming") stop();
  }, [stop]);

  const resetResult = useCallback(() => setResult(null), []);

  return {
    phase,
    countdownLabel,
    elapsed,
    levels,
    level,
    result,
    error,
    uploadProgress,
    start,
    stop,
    cancelCountdown,
    resetResult,
  };
}
