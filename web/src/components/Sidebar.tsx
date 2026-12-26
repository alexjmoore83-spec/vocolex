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
