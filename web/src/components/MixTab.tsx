import { useCallback, useEffect, useRef, useState } from "react";
import {
  Blend,
  Check,
  CloudUpload,
  Download,
  ExternalLink,
  FileAudio,
  Loader2,
  Music2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { api } from "../api";
import type { Mix, Track } from "../types";
import MiniPlayer from "./MiniPlayer";
import { cn, formatTime } from "../lib/format";

interface Props {
  track: Track;
  onMixCreated: (mix: Mix) => void;
  onOpenMixes: () => void;
  onError: (message: string) => void;
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button type="button" className={cn("toggle-row", checked && "is-on")} onClick={() => onChange(!checked)} aria-pressed={checked}>
      <span className="toggle-row__copy">
        <strong>{label}</strong>
        {hint && <span>{hint}</span>}
      </span>
      <span className="switch" aria-hidden="true">
        <i />
      </span>
    </button>
  );
}

export default function MixTab({ track, onMixCreated, onOpenMixes, onError }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [autoAlign, setAutoAlign] = useState(true);
  const [offsetMs, setOffsetMs] = useState(0);
  const [vocalGainDb, setVocalGainDb] = useState(0);
  const [instGainDb, setInstGainDb] = useState(0);
  const [polish, setPolish] = useState(true);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<Mix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  // Reset results when switching songs, keep knobs.
  useEffect(() => {
    setResult(null);
    setError(null);
    setTitle("");
  }, [track.id]);

  const acceptFile = useCallback(
    (f: File | null | undefined) => {
      if (!f) return;
      const ok = f.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|oga|flac|webm|opus|aiff?)$/i.test(f.name);
      if (!ok) {
        setError("That doesn't look like an audio file. Try WAV, MP3, M4A, OGG, FLAC or WEBM.");
        return;
      }
      if (f.size > 80 * 1024 * 1024) {
        setError("That take is over 80 MB. Try compressing it to MP3 or M4A first.");
        return;
      }
      setError(null);
      setResult(null);
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const url = URL.createObjectURL(f);
      previewRef.current = url;
      setPreviewUrl(url);
      setFile(f);
    },
    [],
  );

  const clearFile = () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreviewUrl(null);
    setFile(null);
  };

  const submit = async () => {
    if (!file || busy) return;
    setBusy(true);
    setProgress(0);
    setError(null);
    try {
      const mix = await api.createMix(
        track.id,
        file,
        file.name || "take.wav",
        { kind: "import", title, vocalGainDb, instGainDb, offsetMs, autoAlign, polish },
        (p) => setProgress(p),
      );
      setResult(mix);
      onMixCreated(mix);
      const align = (mix.settings?.align ?? {}) as { applied?: boolean; detected_ms?: number };
      if (autoAlign && align.applied) {
        setOffsetMs(Math.round(Number(align.detected_ms ?? 0)));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't mix that take.";
      setError(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  };

  const align = (result?.settings?.align ?? null) as { applied?: boolean; detected_ms?: number; confidence?: number } | null;

  return (
    <div className="panel-tab">
      <div className="panel-intro">
        <span className="panel-intro__icon panel-intro__icon--lilac">
          <Blend size={17} />
        </span>
        <div>
          <h3>Mix a vocal take</h3>
          <p>Already recorded yourself on another app? Drop your voice in and we'll blend it with the music.</p>
        </div>
      </div>

      {!track.has_instrumental && (
        <div className="soft-note soft-note--peach">
          <Music2 size={15} />
          <span>
            No instrumental yet — we'll mix your voice with the <strong>original song</strong>. Remove the singer's voice for a
            true karaoke blend.
          </span>
        </div>
      )}

      {result ? (
        <div className="result-card">
          <div className="result-card__head">
            <span className="result-card__badge">
              <Sparkles size={14} /> Mix saved
            </span>
            <strong>{result.title}</strong>
            <span>
              {formatTime(result.duration)} · {result.offset_ms > 0 ? `+${Math.round(result.offset_ms)} ms` : `${Math.round(result.offset_ms)} ms`}{" "}
              offset
            </span>
          </div>
          {align?.applied && (
            <div className="align-chip">
              <Wand2 size={14} /> Auto-aligned · moved {Math.round(Number(align.detected_ms ?? 0)) >= 0 ? "+" : ""}
              {Math.round(Number(align.detected_ms ?? 0))} ms
              <span>{Math.round(Number(align.confidence ?? 0) * 100)}% match</span>
            </div>
          )}
          <MiniPlayer src={`${result.audio_url}?t=${encodeURIComponent(result.created_at)}`} wave={result.wave} tone="mix" bars={46} autoPlay />
          <div className="result-card__actions">
            <a className="gradient-btn gradient-btn--sm" href={`${result.download_url}?format=mp3`} download>
              <Download size={14} /> Download MP3
            </a>
            <button type="button" className="soft-btn soft-btn--sm" onClick={onOpenMixes}>
              <ExternalLink size={14} /> My Mixes
            </button>
            <button type="button" className="soft-btn soft-btn--sm" onClick={() => setResult(null)}>
              <RefreshCw size={14} /> Mix again
            </button>
          </div>
        </div>
      ) : (
        <>
          {!file ? (
            <div
              className={cn("dropzone", dragging && "is-dragging")}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                acceptFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
            >
              <span className="dropzone__bubble">
                <CloudUpload size={22} />
              </span>
              <strong>Drop your vocal take here</strong>
              <span>or click to choose · WAV, MP3, M4A, OGG, FLAC, WEBM · up to 80 MB</span>
              <input
                ref={inputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.webm"
                hidden
                onChange={(e) => {
                  acceptFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          ) : (
            <div className="file-card">
              <span className="file-card__icon">
                <FileAudio size={19} />
              </span>
              <div className="file-card__copy">
                <strong title={file.name}>{file.name}</strong>
                <span>
                  {(file.size / (1024 * 1024)).toFixed(1)} MB ·{" "}
                  {file.type || "audio"}
                </span>
              </div>
              <button type="button" className="icon-btn icon-btn--sm" onClick={clearFile} aria-label="Remove file">
                <X size={15} />
              </button>
              {previewUrl && <MiniPlayer src={previewUrl} wave={[]} tone="vocals" bars={40} className="file-card__player" />}
            </div>
          )}

          <Toggle
            checked={autoAlign}
            onChange={(v) => {
              setAutoAlign(v);
              if (!v) setOffsetMs(0);
            }}
            label="Auto-align to the beat"
            hint="Finds where your vocal sits against the original and nudges it into place."
          />
          {!autoAlign && (
            <div className="slider-row">
              <div className="slider-row__label">
                <span>Timing offset</span>
                <strong>
                  {offsetMs > 0 ? "+" : ""}
                  {Math.round(offsetMs)} ms
                </strong>
              </div>
              <input
                type="range"
                min={-8000}
                max={8000}
                step={50}
                value={offsetMs}
                onChange={(e) => setOffsetMs(Number(e.target.value))}
                className="range"
                style={{ ["--val" as string]: `${((offsetMs + 8000) / 16000) * 100}%` }}
              />
              <div className="slider-row__scale">
                <span>earlier</span>
                <span>later</span>
              </div>
            </div>
          )}

          <div className="gain-grid">
            <div className="gain-card">
              <div className="slider-row__label">
                <span>Your voice</span>
                <strong>{vocalGainDb > 0 ? `+${vocalGainDb}` : vocalGainDb} dB</strong>
              </div>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                value={vocalGainDb}
                onChange={(e) => setVocalGainDb(Number(e.target.value))}
                className="range"
                aria-label="Vocal volume"
                style={{ ["--val" as string]: `${((vocalGainDb + 15) / 30) * 100}%` }}
              />
              <span className="gain-card__end">quiet</span>
              <span className="gain-card__end gain-card__end--right">loud</span>
            </div>
            <div className="gain-card">
              <div className="slider-row__label">
                <span>Music</span>
                <strong>{instGainDb > 0 ? `+${instGainDb}` : instGainDb} dB</strong>
              </div>
              <input
                type="range"
                min={-15}
                max={6}
                step={0.5}
                value={instGainDb}
                onChange={(e) => setInstGainDb(Number(e.target.value))}
                className="range"
                aria-label="Instrumental volume"
                style={{ ["--val" as string]: `${((instGainDb + 15) / 21) * 100}%` }}
              />
              <span className="gain-card__end">softer</span>
              <span className="gain-card__end gain-card__end--right">fuller</span>
            </div>
          </div>

          <button type="button" className="advanced-toggle" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}>
            <SlidersHorizontal size={14} />
            {advanced ? "Hide studio polish & title" : "Studio polish & title"}
            <span>{advanced ? "−" : "+"}</span>
          </button>
          {advanced && (
            <div className="advanced-body">
              <Toggle checked={polish} onChange={setPolish} label="Studio polish" hint="Gentle warmth, soft compression and a clean peak limiter." />
              <label className="field">
                <span>Mix title (optional)</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`${track.title} · My take`}
                  maxLength={90}
                />
              </label>
            </div>
          )}

          {error && (
            <div className="inline-error" role="alert">
              {error}
            </div>
          )}

          <button
            type="button"
            className="gradient-btn gradient-btn--full gradient-btn--lg"
            onClick={() => void submit()}
            disabled={!file || busy}
          >
            {busy ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
            {busy ? (progress < 100 ? `Uploading take · ${progress}%` : "Blending with the music…") : "Create my mix"}
          </button>
          {busy && (
            <div className="progress-line progress-line--lg">
              <span style={{ width: `${Math.max(6, progress)}%` }} />
            </div>
          )}
          {!file && <span className="side-cta__note">Nothing is uploaded anywhere — the mix is made right here on your Mac.</span>}
          {file && autoAlign && track.has_vocals && (
            <span className="side-cta__note">
              <Check size={12} /> Auto-align compares your take with the original vocal line to find the perfect timing.
            </span>
          )}
        </>
      )}
    </div>
  );
}
