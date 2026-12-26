import { useMemo, useState } from "react";
import {
  AudioLines,
  Blend,
  Download,
  FileMusic,
  Info,
  Loader2,
  MicVocal,
  Music2,
  Sparkles,
  Trash2,
  TriangleAlert,
  WandSparkles,
} from "lucide-react";
import { api } from "../api";
import type { Mix } from "../types";
import CoverArt from "../components/CoverArt";
import MiniPlayer from "../components/MiniPlayer";
import { cn, formatDate, formatDurationLabel, formatTime, mixKindLabel } from "../lib/format";

interface Props {
  mixes: Mix[];
  loaded: boolean;
  search: string;
  onDelete: (mix: Mix) => void;
  onGoStudio: () => void;
  onMixUpdate?: (mix: Mix) => void;
}

type Filter = "all" | "karaoke" | "import" | "ai_voice";

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All takes" },
  { id: "karaoke", label: "Karaoke" },
  { id: "import", label: "Imported" },
  { id: "ai_voice", label: "My voice" },
];

function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function KindIcon({ kind }: { kind: Mix["kind"] }) {
  if (kind === "ai_voice") return <WandSparkles size={13} />;
  if (kind === "import") return <Blend size={13} />;
  if (kind === "karaoke") return <MicVocal size={13} />;
  return <Music2 size={13} />;
}

export default function MixesPage({ mixes, loaded, search, onDelete, onGoStudio, onMixUpdate }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [vocalOpen, setVocalOpen] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [remixId, setRemixId] = useState<string | null>(null);
  const [remixParams, setRemixParams] = useState({ vocalGain: 0, instGain: 0, keySemitones: 0, clarity: 55, natural: 35 });
  const [remixing, setRemixing] = useState(false);

  const counts = useMemo(
    () => ({
      all: mixes.length,
      karaoke: mixes.filter((m) => m.kind === "karaoke").length,
      import: mixes.filter((m) => m.kind === "import" || m.kind === "custom").length,
      ai_voice: mixes.filter((m) => m.kind === "ai_voice").length,
    }),
    [mixes],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mixes.filter((m) => {
      const fOk = filter === "all" || (filter === "import" ? m.kind === "import" || m.kind === "custom" : m.kind === filter);
      if (!fOk) return false;
      if (!q) return true;
      return `${m.title} ${m.track_title ?? ""} ${m.artist ?? ""} ${m.voice_name ?? ""}`.toLowerCase().includes(q);
    });
  }, [mixes, filter, search]);

  const totalSecs = mixes.reduce((s, m) => s + (m.duration || 0), 0);

  const handleRemix = async () => {
    if (!remixId || remixing) return;
    setRemixing(true);
    try {
      const updated = await api.remixMix(remixId, {
        vocal_gain_db: remixParams.vocalGain,
        inst_gain_db: remixParams.instGain,
        key_semitones: remixParams.keySemitones,
        clarity: remixParams.clarity,
        natural: remixParams.natural,
      });
      // The server now includes remixed_at in settings, which is used as cache key in audio_url
      // This forces the browser to fetch fresh audio files
      onMixUpdate?.(updated);
      setRemixId(null);
    } catch (err) {
      console.error("Remix failed:", err);
    } finally {
      setRemixing(false);
    }
  };

  return (
    <div className="page mixes-page">
      <section className="mix-stats">
        <div className="card stat-card stat-card--pink">
          <span className="stat-card__icon">
            <AudioLines size={19} />
          </span>
          <div>
            <strong>{counts.all}</strong>
            <span>takes saved</span>
          </div>
        </div>
        <div className="card stat-card stat-card--lilac">
          <span className="stat-card__icon">
            <WandSparkles size={19} />
          </span>
          <div>
            <strong>{counts.ai_voice}</strong>
            <span>in your voice</span>
          </div>
        </div>
        <div className="card stat-card stat-card--mint">
          <span className="stat-card__icon">
            <MicVocal size={19} />
          </span>
          <div>
            <strong>{counts.karaoke + counts.import}</strong>
            <span>live &amp; imported takes</span>
          </div>
        </div>
        <div className="card stat-card stat-card--peach">
          <span className="stat-card__icon">
            <FileMusic size={19} />
          </span>
          <div>
            <strong>{totalSecs > 0 ? formatDurationLabel(totalSecs) : "0s"}</strong>
            <span>of you singing</span>
          </div>
        </div>
      </section>

      <div className="section-head mixes-head">
        <div>
          <h2>My Mixes</h2>
          <p>Every karaoke take, imported vocal and voice-clone mix you've made — ready to play or download.</p>
        </div>
        <div className="filter-chips" role="group" aria-label="Filter mixes">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={cn("filter-chip", filter === f.id && "is-active")}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
              <span>{counts[f.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {!loaded ? (
        <div className="mix-list">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card mix-card mix-card--skeleton">
              <span className="skeleton skeleton--mixcover" />
              <div className="mix-card__main">
                <span className="skeleton skeleton--line" />
                <span className="skeleton skeleton--line skeleton--short" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-orb">
            <Sparkles size={26} />
          </div>
          <h3>{mixes.length === 0 ? "No takes yet — your first one is going to be so good" : "Nothing matches that filter"}</h3>
          <p>
            {mixes.length === 0
              ? "Open a song in the Studio and record a karaoke take, import a voice memo, or let My Voice sing it for you. Your mixes land here automatically."
              : "Try another filter or clear your search to see all of your mixes."}
          </p>
          {mixes.length === 0 && (
            <button type="button" className="gradient-btn" onClick={onGoStudio}>
              <MicVocal size={16} /> Go to the Studio
            </button>
          )}
        </div>
      ) : (
        <div className="mix-list">
          {filtered.map((m) => {
            const settings = m.settings || {};
            const align = (settings.align ?? null) as { applied?: boolean; detected_ms?: number; confidence?: number } | null;
            const fallback = settings.fallback === true || m.engine === "timbre-lite";
            const confirming = confirmId === m.id;
            return (
              <article key={m.id} className="card mix-card">
                <div className="mix-card__cover">
                  <CoverArt seed={m.kind === "ai_voice" ? 4 : m.kind === "karaoke" ? 2 : m.kind === "import" ? 3 : (hashSeed(m.track_id || m.id) % 6)} title={m.track_title || m.title} size={108} rounded={24} />
                  <span className={cn("mix-card__kind", `mix-card__kind--${m.kind === "custom" ? "import" : m.kind}`)}>
                    <KindIcon kind={m.kind} />
                    {mixKindLabel(m.kind)}
                  </span>
                </div>

                <div className="mix-card__main">
                  <div className="mix-card__head">
                    <div className="mix-card__titles">
                      <h3>{m.title}</h3>
                      <p>
                        {m.track_title ? (
                          <>
                            {m.track_title}
                            {m.artist ? ` · ${m.artist}` : ""} ·{" "}
                          </>
                        ) : null}
                        {formatDate(m.created_at)}
                      </p>
                    </div>
                    <span className="mix-card__dur">{formatTime(m.duration)}</span>
                  </div>

                  <div className="mix-card__badges">
                    {m.kind === "ai_voice" && m.voice_name && (
                      <span className="pill pill--xs pill--lilac">
                        <WandSparkles size={11} /> Voice: {m.voice_name}
                      </span>
                    )}
                    {m.kind === "ai_voice" && (
                      <span className={cn("pill pill--xs", fallback ? "pill--lemon" : "pill--mint")}>
                        <Sparkles size={11} /> {fallback ? "Lite timbre match" : "Seed-VC"}
                      </span>
                    )}
                    {align?.applied && (
                      <span className="pill pill--xs pill--mint">
                        <Sparkles size={11} /> Auto-aligned {Math.round(Number(align.detected_ms ?? 0)) >= 0 ? "+" : ""}
                        {Math.round(Number(align.detected_ms ?? 0))} ms
                      </span>
                    )}
                    {m.kind !== "ai_voice" && (
                      <span className="pill pill--xs pill--neutral">
                        Voice {m.vocal_gain_db > 0 ? "+" : ""}
                        {m.vocal_gain_db} dB · Music {m.inst_gain_db > 0 ? "+" : ""}
                        {m.inst_gain_db} dB
                      </span>
                    )}
                    {fallback && !!settings.fallback_reason && (
                      <span className="pill pill--xs pill--lemon" title={String(settings.fallback_reason)}>
                        <Info size={11} /> Seed-VC unavailable
                      </span>
                    )}
                  </div>

                  {fallback && (
                    <p className="mix-card__note">
                      <TriangleAlert size={12} /> Seed-VC couldn't run for this take, so it was made with Lite timbre match (EQ tone
                      shaping only — not true voice cloning).
                    </p>
                  )}

                  <MiniPlayer src={`${m.audio_url}?t=${encodeURIComponent(m.created_at)}`} wave={m.wave} tone={m.kind === "ai_voice" ? "vocals" : "mix"} bars={64} />

                  {vocalOpen === m.id && m.vocal_url && (
                    <div className="mix-card__vocal">
                      <span>My vocal only</span>
                      <MiniPlayer src={`${m.vocal_url}?t=${encodeURIComponent(m.created_at)}`} wave={m.vocal_wave || []} tone="vocals" bars={44} compact />
                    </div>
                  )}

                  {remixId === m.id && m.kind === "ai_voice" && (
                    <div className="mix-card__remix">
                      <div className="remix-grid">
                        <div className="remix-row">
                          <label title="Vocal level">Voice</label>
                          <input type="range" min={-18} max={18} step={0.5} value={remixParams.vocalGain} onChange={(e) => setRemixParams({ ...remixParams, vocalGain: Number(e.target.value) })} />
                          <span title="dB">{remixParams.vocalGain > 0 ? "+" : ""}{remixParams.vocalGain}</span>
                        </div>
                        <div className="remix-row">
                          <label title="Instrumental level">Music</label>
                          <input type="range" min={-12} max={6} step={0.5} value={remixParams.instGain} onChange={(e) => setRemixParams({ ...remixParams, instGain: Number(e.target.value) })} />
                          <span title="dB">{remixParams.instGain > 0 ? "+" : ""}{remixParams.instGain}</span>
                        </div>
                        <div className="remix-row">
                          <label title="Shift the entire song up or down in pitch">Key</label>
                          <input type="range" min={-7} max={7} step={1} value={remixParams.keySemitones} onChange={(e) => setRemixParams({ ...remixParams, keySemitones: Number(e.target.value) })} />
                          <span title="semitones">{remixParams.keySemitones > 0 ? "+" : ""}{remixParams.keySemitones}🎵</span>
                        </div>
                        <div className="remix-row">
                          <label title="Brightness restore">Clarity</label>
                          <input type="range" min={0} max={100} step={5} value={remixParams.clarity} onChange={(e) => setRemixParams({ ...remixParams, clarity: Number(e.target.value) })} />
                          <span title="%">{remixParams.clarity}</span>
                        </div>
                        <div className="remix-row">
                          <label title="Dynamics leveling">Natural</label>
                          <input type="range" min={0} max={100} step={5} value={remixParams.natural} onChange={(e) => setRemixParams({ ...remixParams, natural: Number(e.target.value) })} />
                          <span title="%">{remixParams.natural}</span>
                        </div>
                      </div>
                      <div className="remix-actions">
                        <button type="button" className="gradient-btn gradient-btn--sm" onClick={() => void handleRemix()} disabled={remixing}>
                          {remixing ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {remixing ? "Remixing…" : "Apply changes"}
                        </button>
                        <button type="button" className="text-btn text-btn--muted" onClick={() => setRemixId(null)} disabled={remixing}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mix-card__side">
                  <a className="gradient-btn gradient-btn--sm" href={`${m.download_url}?format=mp3`} download>
                    <Download size={14} /> MP3
                  </a>
                  <a className="soft-btn soft-btn--sm" href={`${m.download_url}?format=wav`} download>
                    <Download size={14} /> WAV
                  </a>
                  {m.vocal_url && (
                    <button
                      type="button"
                      className={cn("soft-btn soft-btn--sm", vocalOpen === m.id && "is-active")}
                      onClick={() => setVocalOpen((v) => (v === m.id ? null : m.id))}
                      aria-pressed={vocalOpen === m.id}
                    >
                      <MicVocal size={14} /> {vocalOpen === m.id ? "Hide vocal" : "Vocal only"}
                    </button>
                  )}
                  {m.kind === "ai_voice" && (
                    <button
                      type="button"
                      className={cn("soft-btn soft-btn--sm", remixId === m.id && "is-active")}
                      onClick={() => {
                        if (remixId === m.id) setRemixId(null);
                        else {
                          setRemixId(m.id);
                          const s = m.settings || {};
                          setRemixParams({
                            vocalGain: Number(m.vocal_gain_db || 0),
                            instGain: Number(m.inst_gain_db || 0),
                            keySemitones: Number(s.key_semitones || 0),
                            clarity: Number(s.clarity ?? 55),
                            natural: Number(s.natural ?? 35),
                          });
                        }
                      }}
                      aria-pressed={remixId === m.id}
                    >
                      <WandSparkles size={14} /> {remixId === m.id ? "Hide studio" : "Edit"}
                    </button>
                  )}
                  <div className="mix-card__danger">
                    {confirming ? (
                      <>
                        <button type="button" className="danger-btn danger-btn--sm" onClick={() => onDelete(m)}>
                          Delete for good
                        </button>
                        <button type="button" className="text-btn text-btn--muted" onClick={() => setConfirmId(null)}>
                          Keep it
                        </button>
                      </>
                    ) : (
                      <button type="button" className="icon-btn icon-btn--danger" onClick={() => setConfirmId(m.id)} aria-label={`Delete ${m.title}`} title="Delete mix">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
