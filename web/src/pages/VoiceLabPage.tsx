import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Clock3,
  CloudUpload,
  Info,
  Loader2,
  Mic,
  MicVocal,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
  WandSparkles,
  Waves,
} from "lucide-react";
import { api } from "../api";
import type { EngineHealth, PageId, VoiceProfile } from "../types";
import MiniPlayer from "../components/MiniPlayer";
import { cn, clamp, formatDate, formatDurationLabel, formatTime } from "../lib/format";

interface Props {
  voices: VoiceProfile[];
  health: EngineHealth | null;
  loaded: boolean;
  onRefresh: () => void;
  onGoStudio: (voiceId?: string) => void;
  onToast: (kind: "success" | "error" | "info", title: string, message?: string) => void;
}

interface SampleDraft {
  blob: Blob;
  url: string;
  filename: string;
  duration: number;
  source: "record" | "upload";
}

const SAMPLE_MIME = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
const MAX_SECONDS = 25;

function extFor(mime: string): string {
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("ogg")) return "ogg";
  return "webm";
}

export default function VoiceLabPage({ voices, health, loaded, onRefresh, onGoStudio, onToast }: Props) {
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<SampleDraft | null>(null);
  const [recState, setRecState] = useState<"idle" | "recording">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef("");
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedRef = useRef(0);
  const draftRef = useRef<SampleDraft | null>(null);
  draftRef.current = draft;
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [, forceTick] = useState(0);

  const clearDraft = useCallback(() => {
    const d = draftRef.current;
    if (d?.url) URL.revokeObjectURL(d.url);
    setDraft(null);
  }, []);

  const teardown = useCallback(() => {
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
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.onstop = null;
        try {
          recorderRef.current.stop();
        } catch {
          /* ignore */
        }
      }
      teardown();
      if (draftRef.current?.url) URL.revokeObjectURL(draftRef.current.url);
    };
  }, [teardown]);

  const finishRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
    teardown();
    setRecState("idle");
  }, [teardown]);

  const stopRecording = useCallback(() => {
    finishRecording();
  }, [finishRecording]);

  const startRecording = async () => {
    if (recState === "recording" || saving) return;
    setFormError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (err) {
      console.warn("mic failed", err);
      setFormError("Microphone access is needed to record a sample. Allow it in your browser's site settings, or upload an audio file instead.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      stream.getTracks().forEach((t) => t.stop());
      setFormError("This browser can't record audio. Upload a sample file instead.");
      return;
    }
    streamRef.current = stream;
    let mime = "";
    for (const c of SAMPLE_MIME) {
      if (MediaRecorder.isTypeSupported(c)) {
        mime = c;
        break;
      }
    }
    mimeRef.current = mime;
    chunksRef.current = [];
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 }) : new MediaRecorder(stream);
    recorderRef.current = rec;
    const recordedMime = mime || "audio/webm";

    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recordedMime });
      const secs = clamp((performance.now() - startedRef.current) / 1000, 0, MAX_SECONDS);
      if (!blob.size || secs < 1) {
        setFormError("That recording was too short — hold the note for at least 5 seconds.");
        return;
      }
      if (draftRef.current?.url) URL.revokeObjectURL(draftRef.current.url);
      const url = URL.createObjectURL(blob);
      const next: SampleDraft = { blob, url, filename: `voice-sample.${extFor(recordedMime)}`, duration: secs, source: "record" };
      setDraft(next);
    };
    rec.onerror = () => {
      setFormError("The recorder hit a snag. Please try again.");
      teardown();
      setRecState("idle");
    };

    // Live level meter
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let lastPaint = 0;
      let smooth = 0;
      const tick = (now: number) => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const target = clamp(Math.sqrt(sum / data.length) * 4.4, 0, 1);
        smooth = target > smooth ? target : smooth * 0.9 + target * 0.1;
        if (now - lastPaint > 70) {
          lastPaint = now;
          setLevel(Math.round(smooth * 100) / 100);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      console.warn("meter failed", err);
    }

    startedRef.current = performance.now();
    setElapsed(0);
    setDraft(null);
    rec.start(200);
    setRecState("recording");
    timerRef.current = window.setInterval(() => {
      const s = (performance.now() - startedRef.current) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS - 0.05) finishRecording();
    }, 80);
  };

  const onPickUpload = (f: File | null | undefined) => {
    if (!f) return;
    setFormError(null);
    const ok = f.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|oga|flac|webm|opus|aiff?)$/i.test(f.name);
    if (!ok) {
      setFormError("That doesn't look like an audio file. Try MP3, WAV, M4A, OGG, FLAC or WEBM.");
      return;
    }
    if (f.size > 35 * 1024 * 1024) {
      setFormError("That sample is over 35 MB. Try a shorter clip (10–20 seconds is perfect).");
      return;
    }
    if (draft?.url) URL.revokeObjectURL(draft.url);
    const url = URL.createObjectURL(f);
    setDraft({ blob: f, url, filename: f.name || "voice-sample.wav", duration: 0, source: "upload" });
  };

  const save = async () => {
    if (!draft || saving) return;
    if (!name.trim()) {
      setFormError("Give your voice a name so you can spot it in the Studio.");
      return;
    }
    setSaving(true);
    setSaveProgress(0);
    setFormError(null);
    try {
      const created = await api.createVoice(name.trim(), draft.blob, draft.filename, (p) => setSaveProgress(p));
      onRefresh();
      onToast(
        "success",
        `Voice “${created.name}” is ready`,
        created.note || "Open a song in the Studio and choose My Voice to hear it sing.",
      );
      if (draft.url) URL.revokeObjectURL(draft.url);
      setDraft(null);
      setName("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't save that voice sample.";
      setFormError(message);
      onToast("error", "Couldn't create that voice", message);
    } finally {
      setSaving(false);
    }
  };

  const removeVoice = async (v: VoiceProfile) => {
    setDeletingId(v.id);
    try {
      await api.deleteVoice(v.id);
      setConfirmId(null);
      onRefresh();
      onToast("info", `Deleted “${v.name}”`, "The sample and profile were removed from this Mac.");
    } catch (err) {
      onToast("error", "Couldn't delete that voice", err instanceof Error ? err.message : undefined);
    } finally {
      setDeletingId(null);
    }
  };

  const useVoice = (v: VoiceProfile) => {
    setActivating(true);
    window.setTimeout(() => setActivating(false), 500);
    onGoStudio(v.id);
  };

  const seedvc = health?.engines.voice.seedvc_installed ?? false;

  return (
    <div className="page voicelab-page">
      <section className="voice-hero">
        <div className="card voice-hero__main">
          <span className="eyebrow">
            <Sparkles size={13} /> Voice Lab
          </span>
          <h2>
            One little sample, <em>a whole new voice</em>
          </h2>
          <p>
            Vocolex uses zero-shot singing voice conversion (Seed-VC) to re-sing a song with the timbre of your voice. You
            don't need to train anything — a clean 10–15 second clip is all it takes.
          </p>
          <div className="voice-steps">
            <div className="voice-step">
              <span>1</span>
              <div>
                <strong>Share a sample</strong>
                <p>Record yourself talking or singing, or upload a short voice memo.</p>
              </div>
            </div>
            <div className="voice-step">
              <span>2</span>
              <div>
                <strong>Save your voice</strong>
                <p>We trim, tidy and store it privately on this Mac.</p>
              </div>
            </div>
            <div className="voice-step">
              <span>3</span>
              <div>
                <strong>Let it sing</strong>
                <p>Open any song → My Voice → pick your profile. A few minutes later you'll hear yourself.</p>
              </div>
            </div>
          </div>
          <div className={cn("engine-banner", seedvc ? "is-on" : "is-soft")}>
            <span className="engine-banner__icon">{seedvc ? <Sparkles size={16} /> : <TriangleAlert size={16} />}</span>
            <div>
              <strong>{seedvc ? "Seed-VC voice cloning is installed" : "Seed-VC isn't installed — Lite timbre match will be used"}</strong>
              <span>
                {seedvc
                  ? "True AI singing voice conversion runs on-device. Expect roughly 7× the song length at the Fast setting (a 43-second song took about 5 minutes on Apple Silicon) and longer at higher quality. Lite timbre fallback kicks in only if the engine errors."
                  : "The Studio can still re-tone the original vocal toward your sample's EQ, but this is not true voice cloning."}
              </span>
            </div>
          </div>
        </div>

        <div className="card voice-hero__art" aria-hidden="true">
          <span className="vh-disc" />
          <span className="vh-wave vh-wave--1" />
          <span className="vh-wave vh-wave--2" />
          <span className="vh-wave vh-wave--3" />
          <span className="vh-mic">
            <MicVocal size={44} />
          </span>
          <span className="vh-note vh-note--a">♪</span>
          <span className="vh-note vh-note--b">✦</span>
          <span className="vh-note vh-note--c">♫</span>
          <span className="vh-chip vh-chip--a">
            <Waves size={13} /> your timbre
          </span>
          <span className="vh-chip vh-chip--b">
            <Sparkles size={13} /> zero-shot
          </span>
        </div>
      </section>

      <div className="voicelab-grid">
        <section className="card voice-form">
          <div className="card__head">
            <div className="card__title">
              <span className="card__title-icon card__title-icon--lilac">
                <WandSparkles size={17} />
              </span>
              <div>
                <h2>Create a voice</h2>
                <p>10–15 seconds of clean audio works best. Singing, talking or both is fine.</p>
              </div>
            </div>
          </div>

          <label className="field">
            <span>Voice name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aria, My stage voice, Sunday morning me"
              maxLength={48}
              disabled={saving}
            />
          </label>

          {recState === "recording" ? (
            <div className="voice-rec" role="status" aria-live="polite">
              <div className="voice-rec__top">
                <span className="rec-dot" />
                <strong>Recording your sample</strong>
                <span className={cn("voice-rec__timer", elapsed > MAX_SECONDS - 5 && "is-ending")}>
                  {formatTime(elapsed, true)} / {formatTime(MAX_SECONDS)}
                </span>
              </div>
              <div className="voice-rec__bars" aria-hidden="true">
                {Array.from({ length: 36 }).map((_, i) => {
                  const wave = 0.25 + 0.75 * Math.abs(Math.sin(i * 0.55 + elapsed * 2.2));
                  return <i key={i} style={{ height: `${Math.max(8, level * wave * 100)}%` }} />;
                })}
              </div>
              <div className="voice-rec__level">
                <span>Mic level</span>
                <div className="level-bar">
                  <span style={{ width: `${Math.round(level * 100)}%` }} />
                </div>
                <span>{level < 0.06 ? "speak up a little" : level > 0.92 ? "a bit close to the mic" : "sounds clear"}</span>
              </div>
              <p className="voice-rec__prompt">
                Try: <em>“Twinkle, twinkle, little star, how I wonder what you are…”</em> — or just tell us about your day.
              </p>
              <button type="button" className="stop-btn" onClick={stopRecording}>
                <Square size={14} fill="currentColor" /> Stop recording
              </button>
            </div>
          ) : draft ? (
            <div className="voice-draft">
              <div className="voice-draft__head">
                <span className="voice-draft__badge">
                  <BadgeCheck size={14} /> Sample ready · {draft.source === "record" ? "recorded" : "uploaded"}
                </span>
                <button
                  type="button"
                  className="text-btn text-btn--muted"
                  onClick={() => {
                    clearDraft();
                    setFormError(null);
                  }}
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>
              <MiniPlayer src={draft.url} wave={[]} tone="vocals" bars={52} />
              <p className="voice-draft__hint">
                <Info size={13} /> Not quite right? Record again — make sure there's no music or echo behind your voice.
              </p>
            </div>
          ) : (
            <div className="voice-sources">
              <button type="button" className="voice-source voice-source--record" onClick={() => void startRecording()} disabled={saving}>
                <span className="voice-source__icon">
                  <Mic size={22} />
                </span>
                <strong>Record a sample</strong>
                <span>Up to 25 seconds · we'll keep the best 20</span>
              </button>
              <button type="button" className="voice-source" onClick={() => uploadRef.current?.click()} disabled={saving}>
                <span className="voice-source__icon">
                  <Upload size={22} />
                </span>
                <strong>Upload a file</strong>
                <span>Voice memo, WAV, MP3, M4A, OGG…</span>
              </button>
              <input
                ref={uploadRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm"
                hidden
                onChange={(e) => {
                  onPickUpload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          )}

          {formError && (
            <div className="inline-error" role="alert">
              <TriangleAlert size={15} /> {formError}
            </div>
          )}

          {draft && recState !== "recording" && (
            <button
              type="button"
              className="gradient-btn gradient-btn--full gradient-btn--lg"
              onClick={() => void save()}
              disabled={saving || !name.trim()}
            >
              {saving ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
              {saving ? (saveProgress < 100 ? `Saving sample · ${saveProgress}%` : "Preparing your voice…") : "Save my voice"}
            </button>
          )}

          <div className="voice-tips">
            <h4>For the closest match</h4>
            <ul>
              <li>
                <Check2 /> Quiet room, no background music, TV or fans.
              </li>
              <li>
                <Check2 /> Hold the mic a hand's width away and sing (or speak) naturally — no whispering.
              </li>
              <li>
                <Check2 /> 10–15 seconds is the sweet spot. We trim silence and cap samples at 20 seconds.
              </li>
              <li>
                <Check2 /> Only use your own voice, or a voice you have explicit permission to use.
              </li>
            </ul>
          </div>
        </section>

        <section className="voice-list-wrap">
          <div className="section-head">
            <div>
              <h2>
                My voices <span className="count-bubble">{voices.length}</span>
              </h2>
              <p>Pick a voice to use in the Studio's My Voice panel.</p>
            </div>
          </div>

          {!loaded ? (
            <div className="card voice-empty">
              <Loader2 size={22} className="spin" />
              <p>Loading your voices…</p>
            </div>
          ) : voices.length === 0 ? (
            <div className="card voice-empty">
              <div className="empty-orb">
                <UserRound size={26} />
              </div>
              <h3>No voices yet</h3>
              <p>Record a quick sample on the left or upload a voice memo, and your voice will show up here ready to sing.</p>
            </div>
          ) : (
            <div className="voice-cards">
              {voices.map((v, i) => {
                const confirming = confirmId === v.id;
                const busy = deletingId === v.id;
                return (
                  <article key={v.id} className={cn("card voice-card", `voice-card--tone-${i % 4}`)}>
                    <div className="voice-card__head">
                      <span className="voice-card__avatar">
                        <UserRound size={20} />
                      </span>
                      <div className="voice-card__title">
                        <h3>{v.name}</h3>
                        <p>
                          {formatDate(v.created_at)} · {formatDurationLabel(v.duration)} sample
                        </p>
                      </div>
                      <span className="pill pill--xs pill--mint">
                        <BadgeCheck size={11} /> Ready
                      </span>
                    </div>
                    <MiniPlayer src={`${v.sample_url}?t=${encodeURIComponent(v.created_at)}`} wave={v.wave} tone="vocals" bars={44} compact />
                    {v.note && (
                      <p className="voice-card__note">
                        <Info size={12} /> {v.note}
                      </p>
                    )}
                    <div className="voice-card__actions">
                      <button type="button" className="gradient-btn gradient-btn--sm" onClick={() => useVoice(v)} disabled={activating}>
                        <MicVocal size={14} /> Use in Studio <ArrowRight size={13} />
                      </button>
                      {confirming ? (
                        <>
                          <button type="button" className="danger-btn danger-btn--sm" onClick={() => void removeVoice(v)} disabled={busy}>
                            {busy ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />} Delete for good
                          </button>
                          <button type="button" className="text-btn text-btn--muted" onClick={() => setConfirmId(null)}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button type="button" className="icon-btn icon-btn--danger" onClick={() => setConfirmId(v.id)} aria-label={`Delete ${v.name}`} title="Delete voice">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="card voice-note">
            <div className="voice-note__head">
              <span className="voice-note__icon">
                <ShieldCheck size={18} />
              </span>
              <div>
                <h3>How My Voice works (and what to expect)</h3>
                <p>No training, no cloud uploads — just a clever model that runs on your Mac.</p>
              </div>
            </div>
            <div className="voice-note__grid">
              <div>
                <h4>
                  <Sparkles size={14} /> What happens under the hood
                </h4>
                <p>
                  Vocolex isolates the original singer with Demucs, extracts the melody's pitch contour, and re-synthesises it
                  using your sample's timbre with Seed-VC. The result is mixed back over the instrumental.
                </p>
              </div>
              <div>
                <h4>
                  <Clock3 size={14} /> How long it takes
                </h4>
                <p>
                  On Apple Silicon, a 43-second song at 12 steps (Fast) took about 5 minutes. Budget roughly 7× the song length
                  for 12 steps, about 10× for 20 steps and about 14× for 30 steps. The first run also loads the models.
                </p>
              </div>
              <div>
                <h4>
                  <WandSparkles size={14} /> Best results
                </h4>
                <p>
                  Clean, dry 10–15 second samples; choose <strong>Likeness</strong> around 70% for a natural tone. If Seed-VC
                  can't run, Vocolex automatically falls back to Lite timbre match and labels the mix clearly.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function Check2() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
