import { useCallback, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  CloudUpload,
  FileText,
  Loader2,
  Music2,
  Pencil,
  Play,
  Plus,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { api } from "../api";
import type { Job, Track } from "../types";
import CoverArt from "../components/CoverArt";
import { cn, formatDurationLabel, formatTime } from "../lib/format";

interface Props {
  tracks: Track[];
  jobs: Job[];
  loaded: boolean;
  search: string;
  onPlay: (track: Track) => void;
  onSeparate: (trackId: string, force?: boolean) => void;
  onEditLyrics: (track: Track) => void;
  onFindLyrics: (track: Track) => void;
  findingId: string | null;
  onDelete: (track: Track) => void;
  onRefresh: () => void;
  onToast: (kind: "success" | "error" | "info", title: string, message?: string) => void;
}

interface UploadItem {
  id: string;
  name: string;
  size: number;
  progress: number;
  status: "uploading" | "done" | "error";
  error?: string;
  result?: Track;
}

const ACCEPT = ".mp3,.wav,.flac,.ogg,.oga,.m4a,.aac,.opus,.aiff,.aif,.mp4,.mkv,.mov,.wma,audio/*";
const VALID_EXT = /\.(mp3|wav|flac|ogg|oga|m4a|aac|opus|aiff?|mp4|mkv|mov|wma)$/i;

const COVER_SEEDS = [0, 1, 2, 3, 4, 5];

export default function LibraryPage({
  tracks,
  jobs,
  loaded,
  search,
  onPlay,
  onSeparate,
  onEditLyrics,
  onFindLyrics,
  findingId,
  onDelete,
  onRefresh,
  onToast,
}: Props) {
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [autoLyrics, setAutoLyrics] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const startFiles = useCallback(
    (fileList: FileList | File[] | null) => {
      if (!fileList) return;
      const files = Array.from(fileList);
      if (!files.length) return;
      for (const f of files) {
        const okExt = VALID_EXT.test(f.name) || f.type.startsWith("audio/");
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        if (!okExt) {
          setUploads((u) => [
            { id, name: f.name, size: f.size, progress: 0, status: "error", error: "Unsupported format. Try MP3, WAV, FLAC, OGG, M4A or AAC." },
            ...u,
          ]);
          continue;
        }
        if (f.size > 60 * 1024 * 1024) {
          setUploads((u) => [
            { id, name: f.name, size: f.size, progress: 0, status: "error", error: "File is over 60 MB — that's a little too big for the studio." },
            ...u,
          ]);
          continue;
        }
        setUploads((u) => [{ id, name: f.name, size: f.size, progress: 0, status: "uploading" }, ...u]);
        api
          .uploadTrack(f, { autoLyrics }, (p) => {
            setUploads((u) => u.map((it) => (it.id === id ? { ...it, progress: p } : it)));
          })
          .then((track) => {
            setUploads((u) => u.map((it) => (it.id === id ? { ...it, status: "done", progress: 100, result: track } : it)));
            onRefresh();
            onToast(
              "success",
              `“${track.title}” is in your library`,
              track.lyrics.length ? "Lyrics are timed and ready in the Studio." : "Add lyrics anytime from the song card.",
            );
          })
          .catch((err) => {
            const message = err instanceof Error ? err.message : "Upload failed.";
            setUploads((u) => u.map((it) => (it.id === id ? { ...it, status: "error", error: message } : it)));
            onToast("error", `Couldn't import “${f.name}”`, message);
          });
      }
    },
    [autoLyrics, onRefresh, onToast],
  );

  const dismissUpload = (id: string) => setUploads((u) => u.filter((it) => it.id !== id));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q));
  }, [tracks, search]);

  const activeSeparations = jobs.filter((j) => j.type === "separate" && (j.status === "queued" || j.status === "running"));

  return (
    <div className="page library-page">
      <section
        className={cn("card import-card", dragging && "is-dragging")}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          startFiles(e.dataTransfer.files);
        }}
      >
        <div className="import-card__art" aria-hidden="true">
          <span className="import-card__disc" />
          <span className="import-card__disc import-card__disc--2" />
          <span className="import-card__float import-card__float--a">♪</span>
          <span className="import-card__float import-card__float--b">✦</span>
          <span className="import-card__float import-card__float--c">♫</span>
          <span className="import-card__upload">
            <CloudUpload size={26} />
          </span>
        </div>
        <div className="import-card__copy">
          <span className="eyebrow">
            <Sparkles size={13} /> Import a song
          </span>
          <h2>Drop a song here and make it yours</h2>
          <p>
            MP3, WAV, FLAC, OGG, M4A or AAC up to 60 MB. We'll read the title &amp; artist from names like{" "}
            <em>Artist - Title.mp3</em>, fetch synced lyrics and have the vocal remover ready.
          </p>
          <div className="import-card__actions">
            <button type="button" className="gradient-btn gradient-btn--lg" onClick={() => inputRef.current?.click()}>
              <Upload size={17} /> Choose audio files
            </button>
            <button
              type="button"
              className={cn("check-pill", autoLyrics && "is-on")}
              onClick={() => setAutoLyrics((v) => !v)}
              aria-pressed={autoLyrics}
              title="Look up synced lyrics on LRCLIB when importing"
            >
              <span className="check-pill__box">{autoLyrics && <BadgeCheck size={13} />}</span>
              Auto-find synced lyrics
            </button>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              startFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {dragging && (
          <div className="import-card__overlay">
            <CloudUpload size={30} />
            <strong>Drop to import</strong>
            <span>Release your files anywhere on this card</span>
          </div>
        )}
      </section>

      {uploads.length > 0 && (
        <section className="upload-list" aria-label="Uploads">
          {uploads.map((it) => (
            <div key={it.id} className={cn("upload-row", `is-${it.status}`)}>
              <span className="upload-row__icon">
                {it.status === "uploading" ? <Loader2 size={17} className="spin" /> : it.status === "done" ? <BadgeCheck size={17} /> : <TriangleAlert size={17} />}
              </span>
              <div className="upload-row__body">
                <div className="upload-row__top">
                  <strong>{it.name}</strong>
                  <span>
                    {it.status === "uploading"
                      ? it.progress < 100
                        ? `Uploading · ${it.progress}%`
                        : "Reading audio & lyrics…"
                      : it.status === "done"
                        ? "Added to your library"
                        : it.error}
                  </span>
                </div>
                {it.status === "uploading" && (
                  <div className="progress-line">
                    <span style={{ width: `${Math.max(6, it.progress)}%` }} />
                  </div>
                )}
                {it.status === "done" && it.result && (
                  <div className="upload-row__actions">
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        onPlay(it.result as Track);
                        dismissUpload(it.id);
                      }}
                    >
                      <Play size={12} /> Open in Studio
                    </button>
                    <button type="button" className="text-btn text-btn--muted" onClick={() => dismissUpload(it.id)}>
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
              {it.status !== "uploading" && (
                <button type="button" className="text-btn text-btn--muted upload-row__x" onClick={() => dismissUpload(it.id)} aria-label="Dismiss">
                  ×
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      <div className="section-head">
        <div>
          <h2>
            Your library <span className="count-bubble">{tracks.length}</span>
          </h2>
          <p>
            {activeSeparations.length > 0
              ? `${activeSeparations.length} song${activeSeparations.length > 1 ? "s" : ""} getting vocals removed right now.`
              : "Tap play to open a song on the Studio stage."}
          </p>
        </div>
        {search.trim() && (
          <span className="pill pill--neutral">
            <Search size={12} /> {filtered.length} match{filtered.length === 1 ? "" : "es"} for “{search.trim()}”
          </span>
        )}
      </div>

      {!loaded ? (
        <div className="track-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card track-card track-card--skeleton">
              <span className="skeleton skeleton--cover" />
              <span className="skeleton skeleton--line" />
              <span className="skeleton skeleton--line skeleton--short" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-orb">
            <Music2 size={26} />
          </div>
          <h3>{search.trim() ? "No songs match your search" : "Your library is feeling a little quiet"}</h3>
          <p>
            {search.trim()
              ? "Try a different title or artist — or clear the search to see everything."
              : "Drop an MP3 or WAV above to get started. Vocolex will fetch lyrics and prep the instrumental for you."}
          </p>
        </div>
      ) : (
        <div className="track-grid">
          {filtered.map((t, idx) => {
            const sepJob = jobs.find((j) => j.type === "separate" && j.track_id === t.id && (j.status === "queued" || j.status === "running")) ?? null;
            const aiJob = jobs.find((j) => j.type === "ai_voice" && j.track_id === t.id && (j.status === "queued" || j.status === "running")) ?? null;
            const finding = findingId === t.id;
            const coverSeed = COVER_SEEDS[(t.cover_seed + idx) % COVER_SEEDS.length];
            const stemBadge =
              t.separation_engine === "htdemucs"
                ? "AI stems"
                : t.separation_engine === "dsp" || t.separation_engine === "dsp-fallback"
                  ? "Quick stems"
                  : t.separation_engine === "studio-reference"
                    ? "Instrumental"
                    : null;
            return (
              <article key={t.id} className="card track-card">
                <div className="track-card__art">
                  <CoverArt seed={coverSeed} title={t.title} size="100%" rounded={22} />
                  <button type="button" className="track-card__play" onClick={() => onPlay(t)} aria-label={`Play ${t.title} in Studio`}>
                    <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />
                  </button>
                  <span className="track-card__dur">{formatTime(t.duration)}</span>
                  {t.is_demo && <span className="track-card__ribbon">✦ Vocolex original</span>}
                </div>

                <div className="track-card__body">
                  <div className="track-card__heading">
                    <h3 title={t.title}>{t.title}</h3>
                    <p title={t.artist}>{t.artist}</p>
                  </div>

                  <div className="track-card__badges">
                    {t.lyrics.length > 0 ? (
                      <span className={cn("pill pill--xs", t.lyrics_synced ? "pill--mint" : "pill--lemon")}>
                        <FileText size={11} /> {t.lyrics_synced ? "Synced lyrics" : "Timed lyrics"}
                      </span>
                    ) : (
                      <span className="pill pill--xs pill--neutral">No lyrics</span>
                    )}
                    {t.has_instrumental && stemBadge && (
                      <span className="pill pill--xs pill--lilac">
                        <Sparkles size={11} /> {stemBadge}
                      </span>
                    )}
                    {t.bpm && <span className="pill pill--xs pill--sky">{t.bpm} BPM</span>}
                  </div>

                  {sepJob ? (
                    <div className="track-card__progress" role="status" aria-live="polite">
                      <div className="track-card__progress-top">
                        <span>
                          <Loader2 size={12} className="spin" /> {sepJob.stage || "Removing vocals…"}
                        </span>
                        <strong>{Math.round(sepJob.progress)}%</strong>
                      </div>
                      <div className="progress-line">
                        <span style={{ width: `${Math.max(4, sepJob.progress)}%` }} />
                      </div>
                    </div>
                  ) : aiJob ? (
                    <div className="track-card__progress" role="status" aria-live="polite">
                      <div className="track-card__progress-top">
                        <span>
                          <Loader2 size={12} className="spin" /> My Voice · {aiJob.stage || "Singing…"}
                        </span>
                        <strong>{Math.round(aiJob.progress)}%</strong>
                      </div>
                      <div className="progress-line">
                        <span style={{ width: `${Math.max(4, aiJob.progress)}%` }} />
                      </div>
                    </div>
                  ) : null}

                  <div className="track-card__actions">
                    <button type="button" className="gradient-btn gradient-btn--sm" onClick={() => onPlay(t)}>
                      <Play size={13} fill="currentColor" /> Play in Studio
                    </button>
                    {!t.has_instrumental && !sepJob ? (
                      <button type="button" className="soft-btn soft-btn--sm" onClick={() => onSeparate(t.id, false)} title="Remove the singer's voice">
                        <Scissors size={13} /> Remove vocals
                      </button>
                    ) : t.has_instrumental && !sepJob ? (
                      <button
                        type="button"
                        className="soft-btn soft-btn--sm"
                        onClick={() => onSeparate(t.id, true)}
                        title={t.separation_engine === "htdemucs" ? "Run AI vocal removal again" : "Re-do with AI stems"}
                      >
                        <Scissors size={13} /> {t.separation_engine === "htdemucs" ? "Re-separate" : "AI stems"}
                      </button>
                    ) : null}
                    {t.lyrics.length === 0 ? (
                      <button type="button" className="soft-btn soft-btn--sm" onClick={() => onFindLyrics(t)} disabled={finding}>
                        {finding ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} Find lyrics
                      </button>
                    ) : (
                      <button type="button" className="soft-btn soft-btn--sm" onClick={() => onEditLyrics(t)} title="Edit lyrics">
                        <Pencil size={13} /> Lyrics
                      </button>
                    )}
                    <button type="button" className="icon-btn icon-btn--danger task-delete" onClick={() => onDelete(t)} aria-label={`Delete ${t.title}`} title="Delete song">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
          <button type="button" className="card track-card track-card--new" onClick={() => inputRef.current?.click()}>
            <span className="track-card__new-icon">
              <Plus size={22} />
            </span>
            <strong>Add another song</strong>
            <span>Drop files anywhere on the import card above</span>
          </button>
        </div>
      )}

      {tracks.length > 0 && (
        <p className="library-foot">
          {tracks.reduce((sum, t) => sum + t.duration, 0) > 0 && (
            <>
              {tracks.length} song{tracks.length === 1 ? "" : "s"} ·{" "}
              {formatDurationLabel(tracks.reduce((sum, t) => sum + t.duration, 0))} of music · everything stored locally on this Mac
            </>
          )}
        </p>
      )}
    </div>
  );
}
