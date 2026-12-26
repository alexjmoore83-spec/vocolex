import { AudioLines, Disc3, Heart, LibraryBig, MicVocal, ShieldCheck, Sparkles, WandSparkles } from "lucide-react";
import type { EngineHealth, PageId } from "../types";
import { cn } from "../lib/format";

interface Props {
  page: PageId;
  onNavigate: (page: PageId) => void;
  counts: { tracks: number; mixes: number; voices: number };
  health: EngineHealth | null;
}

const NAV: Array<{ id: PageId; label: string; icon: typeof MicVocal; hint: string }> = [
  { id: "studio", label: "Studio", icon: MicVocal, hint: "Play, sing & record" },
  { id: "library", label: "Library", icon: LibraryBig, hint: "Your songs" },
  { id: "mixes", label: "My Mixes", icon: AudioLines, hint: "Takes & exports" },
  { id: "voice-lab", label: "Voice Lab", icon: WandSparkles, hint: "Your voice sample" },
];

export default function Sidebar({ page, onNavigate, counts, health }: Props) {
  const voiceReady = health?.engines.voice.seedvc_installed;
  return (
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => onNavigate("studio")} aria-label="Vocolex home">
        <span className="brand__mark">
          <Sparkles size={22} strokeWidth={2.2} />
        </span>
        <span className="brand__text">
          <span className="brand__name">vocolex</span>
          <span className="brand__tag">your voice, but make it magic</span>
        </span>
      </button>

      <div className="sidebar__label">Your studio</div>
      <nav className="nav" aria-label="Main navigation">
        {NAV.map((item) => {
          const Icon = item.icon;
          const badge =
            item.id === "library" ? counts.tracks : item.id === "mixes" ? counts.mixes : item.id === "voice-lab" ? counts.voices : 0;
          return (
            <button
              key={item.id}
              type="button"
              className={cn("nav__item", page === item.id && "is-active")}
              onClick={() => onNavigate(item.id)}
              aria-current={page === item.id ? "page" : undefined}
            >
              <span className="nav__icon">
                <Icon size={19} strokeWidth={2.1} />
              </span>
              <span className="nav__copy">
                <span className="nav__title">{item.label}</span>
                <span className="nav__hint">{item.hint}</span>
              </span>
              {badge > 0 && <span className="nav__badge">{badge}</span>}
            </button>
          );
        })}
      </nav>

      <div className="sidebar__promo">
        <span className="sidebar__promo-blob sidebar__promo-blob--a" />
        <span className="sidebar__promo-blob sidebar__promo-blob--b" />
        <div className="sidebar__promo-icon">
          <Heart size={16} fill="currentColor" />
        </div>
        <p className="sidebar__promo-kicker">Voice Lab</p>
        <h3>Got 15 seconds? Teach Vocolex your voice.</h3>
        <p>One little sample lets you hear any song in your own voice.</p>
        <button type="button" className="sidebar__promo-btn" onClick={() => onNavigate("voice-lab")}>
          {counts.voices > 0 ? "Open my voices" : "Create my voice"}
          <Sparkles size={14} />
        </button>
      </div>

      <div className="sidebar__footer">
        <div className="sidebar__engine" title={health?.engines.voice.note}>
          <span className={cn("status-dot", health ? "is-online" : "is-offline")} />
          <div>
            <strong>{health ? "Studio engine ready" : "Connecting…"}</strong>
            <span>
              {health?.engines.separation.installed ? "Demucs stems" : "Quick DSP stems"} · {voiceReady ? "Seed-VC voice" : "Lite voice"}
            </span>
          </div>
          <ShieldCheck size={16} />
        </div>
        <div className="sidebar__palette" aria-hidden="true">
          <span style={{ background: "#FF7DBB" }} />
          <span style={{ background: "#B48CFF" }} />
          <span style={{ background: "#79D8FF" }} />
          <span style={{ background: "#7EE8D2" }} />
          <span style={{ background: "#FFD27D" }} />
          <em>made to sparkle</em>
          <Disc3 size={13} />
        </div>
      </div>
    </aside>
  );
}
