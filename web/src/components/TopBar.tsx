import { useEffect, useRef, useState } from "react";
import { Bell, Check, Loader2, Search, Sparkles, TriangleAlert, X } from "lucide-react";
import type { Job, PageId, Track } from "../types";
import { cn } from "../lib/format";

interface Props {
  greetingText: string;
  page: PageId;
  search: string;
  onSearchChange: (v: string) => void;
  onSearchSubmit: () => void;
  jobs: Job[];
  tracks: Track[];
}

const PAGE_TITLES: Record<PageId, { title: string; sub: string }> = {
  studio: { title: "Your stage is ready", sub: "Pick a song, press play, and let the lyrics lead." },
  library: { title: "Your music, all in one place", sub: "Import a song and Vocolex takes it from there." },
  mixes: { title: "Every take, kept safe", sub: "Karaoke nights, imported vocals and voice-clone mixes." },
  "voice-lab": { title: "A little sample, a whole new voice", sub: "Record 10–15 seconds and hear yourself on any track." },
};

export default function TopBar({ greetingText, page, search, onSearchChange, onSearchSubmit, jobs, tracks }: Props) {
  const [open, setOpen] = useState(false);
  const [toastDismissed, setToastDismissed] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const active = jobs.filter((j) => j.status === "queued" || j.status === "running");
  const recent = jobs.slice(0, 6);
  const meta = PAGE_TITLES[page];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const trackName = (id: string | null) => tracks.find((t) => t.id === id)?.title ?? "Track";

  return (
    <header className="topbar">
      <div className="topbar__hello">
        <p className="topbar__eyebrow">
          <Sparkles size={13} /> {meta.title}
        </p>
        <h1>
          {greetingText} <span className="topbar__spark">✦</span>
        </h1>
        <p className="topbar__sub">{meta.sub}</p>
      </div>

      <div className="topbar__actions">
        <form
          className="searchbox"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
            inputRef.current?.blur();
          }}
        >
          <Search size={17} />
          <input
            ref={inputRef}
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search songs or artists…"
            aria-label="Search songs or artists"
          />
          <kbd>/</kbd>
        </form>

        {active.length > 0 && toastDismissed !== active[0].id && (
          <button
            type="button"
            className="topbar__activity-chip"
            onClick={() => setOpen(true)}
            title="See studio activity"
          >
            <Loader2 size={14} className="spin" />
            <span>
              {active[0].type === "ai_voice" ? "Singing in your voice" : "Removing vocals"}
              <strong>{Math.round(active[0].progress)}%</strong>
            </span>
            <X
              size={13}
              onClick={(e) => {
                e.stopPropagation();
                setToastDismissed(active[0].id);
              }}
            />
          </button>
        )}

        <div className="topbar__bell-wrap" ref={popRef}>
          <button
            type="button"
            className={cn("icon-btn topbar__bell", open && "is-active")}
            aria-label="Studio activity"
            onClick={() => setOpen((o) => !o)}
          >
            <Bell size={19} />
            {active.length > 0 && <span className="topbar__bell-dot">{active.length}</span>}
          </button>
          {open && (
            <div className="activity-pop">
              <div className="activity-pop__head">
                <div>
                  <strong>Studio activity</strong>
                  <span>Jobs keep cooking while you browse.</span>
                </div>
                <button type="button" className="icon-btn icon-btn--sm" onClick={() => setOpen(false)} aria-label="Close">
                  <X size={15} />
                </button>
              </div>
              <div className="activity-pop__list">
                {recent.length === 0 && <p className="activity-pop__empty">Nothing here yet. Remove some vocals or sing a take and you'll see it here.</p>}
                {recent.map((job) => {
                  const isActive = job.status === "queued" || job.status === "running";
                  return (
                    <div key={job.id} className={cn("activity-row", isActive && "is-active")}>
                      <span className={cn("activity-row__icon", `is-${job.status}`)}>
                        {job.status === "done" ? (
                          <Check size={14} />
                        ) : job.status === "error" ? (
                          <TriangleAlert size={14} />
                        ) : (
                          <Loader2 size={14} className="spin" />
                        )}
                      </span>
                      <div className="activity-row__body">
                        <div className="activity-row__title">
                          <strong>{job.type === "ai_voice" ? `My Voice · ${trackName(job.track_id)}` : `Vocal remover · ${trackName(job.track_id)}`}</strong>
                          <span>{isActive ? `${Math.round(job.progress)}%` : job.status === "done" ? "Done" : "Failed"}</span>
                        </div>
                        <p>{job.status === "error" ? job.error || "Something went wrong" : job.stage}</p>
                        {isActive && (
                          <div className="progress-line">
                            <span style={{ width: `${Math.max(3, job.progress)}%` }} />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="avatar" title="You're the star of this show">
          <span>A</span>
          <i />
        </div>
      </div>
    </header>
  );
}
