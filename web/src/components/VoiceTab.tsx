import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  CircleAlert,
  Download,
  ExternalLink,
  Gauge,
  Info,
  Loader2,
  Pause,
  Play,
  Sparkles,
  UserRound,
  WandSparkles,
} from "lucide-react";
import { api } from "../api";
import type { Job, Mix, Track, VoiceProfile } from "../types";
import MiniPlayer from "./MiniPlayer";
import { cn, formatDurationLabel, formatTime } from "../lib/format";

interface Props {
  track: Track;
  voices: VoiceProfile[];
  jobs: Job[];
  mixes: Mix[];
  refreshJobs: () => void;
  onOpenVoiceLab: () => void;
  onOpenMixes: () => void;
  onError: (message: string) => void;
  preferredVoiceId?: string | null;
}

function SampleButton({ url, name }: { url: string; name: string }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onEnd = () => setPlaying(false);
    const onPause = () => setPlaying(false);
    a.addEventListener("ended", onEnd);
    a.addEventListener("pause", onPause);
    return () => {
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("pause", onPause);
      a.pause();
    };
  }, []);
  return (
    <button
      type="button"
      className={cn("sample-btn", playing && "is-playing")}
      aria-label={playing ? `Pause ${name} sample` : `Play ${name} sample`}
      onClick={(e) => {
        e.stopPropagation();
        const a = ref.current;
        if (!a) return;
        if (a.paused) {
          document.querySelectorAll("audio").forEach((el) => {
            if (el !== a) el.pause();
          });
          a.currentTime = 0;
          a.play().then(() => setPlaying(true)).catch(() => undefined);
        } else {
          a.pause();
        }
      }}
    >
      {playing ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" style={{ marginLeft: 1 }} />}
      <audio ref={ref} src={url} preload="none" />
    </button>
  );
}

const STEP_OPTIONS = [
  { value: 12, label: "12", hint: "Fast" },
  { value: 20, label: "20", hint: "Balanced" },
  { value: 30, label: "30", hint: "Best quality" },
];

function readConsent(): boolean {
  try {
    return window.localStorage.getItem("vocolex.voiceConsent") === "1";
  } catch {
    return false;
  }
}

export default function VoiceTab({ track, voices, jobs, mixes, refreshJobs, onOpenVoiceLab, onOpenMixes, onError, preferredVoiceId }: Props) {
  const [voiceId, setVoiceId] = useState<string>(preferredVoiceId || voices[0]?.id || "");
  const [consent, setConsent] = useState<boolean>(readConsent);
  const [cfg, setCfg] = useState(0.7);
  const [steps, setSteps] = useState(20);
  const [vocalGainDb, setVocalGainDb] = useState(0);
  const [instGainDb, setInstGainDb] = useState(0);
  const [title, setTitle] = useState("");
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!voices.some((v) => v.id === voiceId)) setVoiceId(voices[0]?.id ?? "");
  }, [voices, voiceId]);

  useEffect(() => {
    if (preferredVoiceId && voices.some((v) => v.id === preferredVoiceId)) setVoiceId(preferredVoiceId);
  }, [preferredVoiceId, voices]);

  const trackJobs = jobs.filter((j) => j.type === "ai_voice" && j.track_id === track.id);
  const job = trackJobs[0] ?? null;
  const active = !!job && (job.status === "queued" || job.status === "running");
  const doneMix = job?.status === "done" && job.mix_id ? mixes.find((m) => m.id === job.mix_id) ?? null : null;
  const selected = voices.find((v) => v.id === voiceId) ?? null;
  // Measured on Apple Silicon: a 43-second song at 12 steps took ~4.9 minutes (model already cached).
  // Model the cost as a fixed per-song-minute overhead plus a per-step cost, and give an honest range.
  const perSongMinute = 2.2 + 0.39 * steps;
  const estMinutes = Math.max(1.5, (track.duration / 60) * perSongMinute);
  const lo = Math.max(1, Math.round(estMinutes * 0.85));
  const hi = Math.max(lo + 1, Math.round(estMinutes * 1.2));
  const estimate = `about ${lo}–${hi} minutes`;
  // Seed-VC's runner converts at most 420 s of lead vocal, so longer songs are politely declined.
  const tooLong = track.duration > 420;

  const start = async () => {
    if (!voiceId || starting || active || !consent) return;
    setStarting(true);
    try {
      await api.startVoiceJob(track.id, {
        voice_id: voiceId,
        steps,
        cfg,
        vocal_gain_db: vocalGainDb,
        inst_gain_db: instGainDb,
        title: title.trim() || undefined,
      });
      refreshJobs();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't start the voice job.");
    } finally {
      setStarting(false);
    }
  };

  if (voices.length === 0) {
    return (
      <div className="panel-tab">
        <div className="side-cta">
          <div className="side-cta__art side-cta__art--lilac">
            <WandSparkles size={22} />
          </div>
          <h3>Hear this song in your voice</h3>
          <p>
            Vocolex can re-sing “{track.title}” using your voice from a short 10–15 second sample. First, let's create your
            voice profile.
          </p>
          <button type="button" className="gradient-btn gradient-btn--full" onClick={onOpenVoiceLab}>
            <Sparkles size={16} /> Create my voice
          </button>
          <span className="side-cta__note">One sample unlocks every song in your library.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="panel-tab">
      <div className="panel-intro">
        <span className="panel-intro__icon panel-intro__icon--lilac">
          <WandSparkles size={17} />
        </span>
        <div>
          <h3>Sing it in my voice</h3>
          <p>Vocolex re-sings the lead vocal with your voice timbre and mixes it over the instrumental.</p>
        </div>
      </div>

      {active && job ? (
        <div className="voice-progress">
          <div className="voice-progress__top">
            <span className="voice-progress__orb">
              <Sparkles size={19} />
            </span>
            <div>
              <strong>Your voice is on stage</strong>
              <span>{job.stage || "Getting things ready…"}</span>
            </div>
            <em>{Math.round(job.progress)}%</em>
          </div>
          <div className="progress-line progress-line--xl">
            <span style={{ width: `${Math.max(4, job.progress)}%` }} />
          </div>
          <div className="voice-progress__steps" aria-hidden="true">
            {["Prepare", "Analyse", "Sing", "Mix"].map((label, i) => {
              const at = [0, 12, 30, 89][i];
              const nextAt = [12, 30, 89, 101][i];
              const state = job.progress >= nextAt ? "done" : job.progress >= at ? "now" : "todo";
              return (
                <span key={label} className={cn("vstep", `is-${state}`)}>
                  <i />
                  {label}
                </span>
              );
            })}
          </div>
          <p className="voice-progress__note">
            <Info size={13} /> Singing in your voice is the slow part — feel free to browse Library or My Mixes while it
            finishes. We'll let you know here and with a notification.
          </p>
        </div>
      ) : (
        <>
          {doneMix && job?.status === "done" && (
            <div className="result-card result-card--lilac">
              <div className="result-card__head">
                <span className="result-card__badge">
                  <Sparkles size={14} /> {job.result?.engine === "timbre-lite" ? "Lite voice ready" : "Your voice is ready"}
                </span>
                <strong>{doneMix.title}</strong>
                <span>
                  {doneMix.voice_name ? `Voice: ${doneMix.voice_name} · ` : ""}
                  {formatTime(doneMix.duration)}
                </span>
              </div>
              {job.result?.engine === "timbre-lite" && (
                <p className="soft-note soft-note--lemon">
                  <Info size={14} /> Seed-VC couldn't run, so we used Lite timbre match. It shapes the vocal tone toward your
                  sample, but it isn't true voice cloning.
                </p>
              )}
              <MiniPlayer src={`${doneMix.audio_url}?t=${encodeURIComponent(doneMix.created_at)}`} wave={doneMix.wave} tone="mix" bars={46} autoPlay />
              <div className="result-card__actions">
                <a className="gradient-btn gradient-btn--sm" href={`${doneMix.download_url}?format=mp3`} download>
                  <Download size={14} /> Download MP3
                </a>
                <button type="button" className="soft-btn soft-btn--sm" onClick={onOpenMixes}>
                  <ExternalLink size={14} /> My Mixes
                </button>
              </div>
            </div>
          )}

          {job?.status === "error" && (
            <div className="inline-error inline-error--block" role="alert">
              <CircleAlert size={16} />
              <div>
                <strong>That voice run didn't finish</strong>
                <p>{job.error || "Something went wrong while singing in your voice."}</p>
              </div>
            </div>
          )}

          <div className="voice-picker" role="radiogroup" aria-label="Choose a voice">
            {voices.map((v) => {
              const on = v.id === voiceId;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={cn("voice-option", on && "is-selected")}
                  onClick={() => setVoiceId(v.id)}
                >
                  <span className="voice-option__avatar">
                    <UserRound size={16} />
                  </span>
                  <span className="voice-option__copy">
                    <strong>{v.name}</strong>
                    <span>{formatDurationLabel(v.duration)} sample</span>
                  </span>
                  <SampleButton url={v.sample_url} name={v.name} />
                  <span className="radio-dot" aria-hidden="true" />
                </button>
              );
            })}
            <button type="button" className="voice-option voice-option--add" onClick={onOpenVoiceLab}>
              <span className="voice-option__avatar">
                <Sparkles size={15} />
              </span>
              <span className="voice-option__copy">
                <strong>Add another voice</strong>
                <span>Record or upload a new sample</span>
              </span>
              <ArrowRight size={15} />
            </button>
          </div>

          <div className="slider-row">
            <div className="slider-row__label">
              <span className="slider-row__with-icon">
                <WandSparkles size={14} /> Likeness
              </span>
              <strong>{Math.round(cfg * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0.3}
              max={1}
              step={0.05}
              value={cfg}
              onChange={(e) => setCfg(Number(e.target.value))}
              className="range range--lilac"
              aria-label="Voice likeness"
              style={{ ["--val" as string]: `${((cfg - 0.3) / 0.7) * 100}%` }}
            />
            <div className="slider-row__scale">
              <span>smoother &amp; natural</span>
              <span>closer to my sample</span>
            </div>
          </div>

          <div className="segmented-block">
            <div className="slider-row__label">
              <span className="slider-row__with-icon">
                <Gauge size={14} /> Quality &amp; detail
              </span>
              <strong>{STEP_OPTIONS.find((s) => s.value === steps)?.hint}</strong>
            </div>
            <div className="segmented" role="group" aria-label="Detail level">
              {STEP_OPTIONS.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={cn("segmented__btn", steps === s.value && "is-active")}
                  aria-pressed={steps === s.value}
                  onClick={() => setSteps(s.value)}
                >
                  <strong>{s.label}</strong>
                  <span>{s.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="gain-grid">
            <div className="gain-card">
              <div className="slider-row__label">
                <span>Voice</span>
                <strong>{vocalGainDb > 0 ? `+${vocalGainDb}` : vocalGainDb} dB</strong>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={vocalGainDb}
                onChange={(e) => setVocalGainDb(Number(e.target.value))}
                className="range range--lilac"
                aria-label="Voice level"
                style={{ ["--val" as string]: `${((vocalGainDb + 12) / 24) * 100}%` }}
              />
            </div>
            <div className="gain-card">
              <div className="slider-row__label">
                <span>Music</span>
                <strong>{instGainDb > 0 ? `+${instGainDb}` : instGainDb} dB</strong>
              </div>
              <input
                type="range"
                min={-12}
                max={6}
                step={0.5}
                value={instGainDb}
                onChange={(e) => setInstGainDb(Number(e.target.value))}
                className="range range--lilac"
                aria-label="Music level"
                style={{ ["--val" as string]: `${((instGainDb + 12) / 18) * 100}%` }}
              />
            </div>
          </div>

          <label className="field">
            <span>Title (optional)</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`${track.title} · My Voice`}
              maxLength={90}
            />
          </label>

          <div className="soft-note soft-note--lilac">
            <AudioLines size={15} />
            <span>
              {selected ? (
                <>
                  <strong>{selected.name}</strong> will sing “{track.title}”.{" "}
                </>
              ) : null}
              Expect <strong>{estimate}</strong> for this {Math.round(track.duration)}s song. Timing is based on Apple Silicon
              measurements (a 43s song at 12 steps took about 5 minutes; 30 steps is slower, 12 is faster). You can keep using
              Vocolex while it works.
              {tooLong && (
                <>
                  {" "}
                  <strong>This song is longer than 7 minutes — My Voice currently handles songs up to 7:00.</strong>
                </>
              )}
            </span>
          </div>

          <button
            type="button"
            className={cn("consent-row", consent && "is-on")}
            onClick={() => {
              const next = !consent;
              setConsent(next);
              try {
                window.localStorage.setItem("vocolex.voiceConsent", next ? "1" : "0");
              } catch {
                /* ignore */
              }
            }}
            aria-pressed={consent}
          >
            <span className="consent-row__box">{consent && <Check size={13} />}</span>
            <span>
              I'm using my own voice (or have permission) and I understand this creates an AI-sung version that stays on this
              Mac.
            </span>
          </button>

          <button
            type="button"
            className="gradient-btn gradient-btn--full gradient-btn--lg"
            onClick={() => void start()}
            disabled={starting || !voiceId || !consent || tooLong}
            title={tooLong ? "My Voice currently handles songs up to 7 minutes" : consent ? undefined : "Please confirm you have permission to use this voice"}
          >
            {starting ? <Loader2 size={17} className="spin" /> : <WandSparkles size={17} />}
            {starting ? "Warming up the stage…" : "Sing it in my voice"}
          </button>
          <span className="side-cta__note">
            <WandSparkles size={12} /> Change quality above to trade speed for detail — Balanced (20 steps) is the usual sweet
            spot.
          </span>
        </>
      )}
    </div>
  );
}
