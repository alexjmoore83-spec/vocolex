import { AudioLines, Disc3, Heart, LibraryBig, Moon, MicVocal, ShieldCheck, Sparkles, Sun, WandSparkles } from "lucide-react";
import type { EngineHealth, PageId } from "../types";
import { cn } from "../lib/format";
import { useDarkMode } from "../hooks/useDarkMode";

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
  const [isDark, setDarkMode] = useDarkMode();
  return (
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => onNavigate("studio")} aria-label="Vocolex home">
        <span className="brand__mark">
          <svg viewBox="0 0 512 512" width="44" height="44" aria-hidden="true">
            <defs>
              <linearGradient id="sb-vx-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FF5CA8" />
                <stop offset="35%" stopColor="#B06BFF" />
                <stop offset="70%" stopColor="#4EC3FF" />
                <stop offset="100%" stopColor="#53E5C4" />
              </linearGradient>
              <radialGradient id="sb-vx-glow-tl" cx="0.22" cy="0.18" r="0.55">
                <stop offset="0%" stopColor="#FFE07D" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#FFE07D" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="sb-vx-wave" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#FFE27A" />
                <stop offset="50%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#96FFEA" />
              </linearGradient>
            </defs>
            <rect x="0" y="0" width="512" height="512" rx="132" fill="url(#sb-vx-bg)" />
            <rect x="0" y="0" width="512" height="512" rx="132" fill="url(#sb-vx-glow-tl)" />
            <path d="M126 144 C120 128, 132 112, 149 112 L182 112 C194 112, 204 120, 209 131 L276 308 L244 382 C239 393, 224 393, 219 382 L126 144 Z" fill="#FFFFFF" />
            <path d="M386 144 C392 128, 380 112, 363 112 L330 112 C318 112, 308 120, 303 131 L236 308 L256 358 C261 370, 277 370, 282 358 L386 144 Z" fill="#EFFBFF" />
            <g fill="url(#sb-vx-wave)">
              <rect x="218" y="168" width="16" height="54" rx="8" opacity="0.92" />
              <rect x="248" y="136" width="16" height="96" rx="8" />
              <rect x="278" y="160" width="16" height="62" rx="8" opacity="0.92" />
            </g>
            <circle cx="388" cy="368" r="16" fill="#FFE07D" />
            <circle cx="122" cy="362" r="12" fill="#98FFEA" />
          </svg>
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
          <div>
            <strong>Your Vocolex Studio</strong>
            <span>
              {health?.engines.separation.installed ? "Demucs stems" : "Quick DSP stems"} · {voiceReady ? "Seed-VC voice" : "Lite voice"}
            </span>
          </div>
          <ShieldCheck size={16} />
        </div>
        <button
          type="button"
          className="sidebar__theme-toggle"
          onClick={() => setDarkMode(!isDark)}
          title={isDark ? "Light mode" : "Dark mode"}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <div className="sidebar__palette" aria-hidden="true">
          <span style={{ background: "#FF7DBB" }} />
          <span style={{ background: "#B48CFF" }} />
          <span style={{ background: "#79D8FF" }} />
          <span style={{ background: "#7EE8D2" }} />
          <span style={{ background: "#FFD27D" }} />
          <em>Alex @ 2026</em>
          <Disc3 size={13} />
        </div>
      </div>
    </aside>
  );
}
