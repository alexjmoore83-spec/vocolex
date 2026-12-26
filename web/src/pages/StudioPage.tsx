import { useEffect, useMemo, useRef, useState } from "react";
import { Blend, MicVocal, Plus, Sparkles, WandSparkles } from "lucide-react";
import type { EngineHealth, Job, Mix, PageId, Track, VoiceProfile } from "../types";
import type { StudioPlayer } from "../hooks/useStudioPlayer";
import { useKaraokeRecorder } from "../hooks/useKaraokeRecorder";
import CoverArt from "../components/CoverArt";
import LyricsStage from "../components/LyricsStage";
import PlayerCard from "../components/PlayerCard";
import RecordTab from "../components/RecordTab";
import MixTab from "../components/MixTab";
import VoiceTab from "../components/VoiceTab";
import { cn, formatTime } from "../lib/format";

type PanelTab = "record" | "mix" | "voice";

interface Props {
  player: StudioPlayer;
  tracks: Track[];
  voices: VoiceProfile[];
  mixes: Mix[];
  jobs: Job[];
  health: EngineHealth | null;
  search: string;
  onSeparate: (trackId: string, force?: boolean) => void;
  onMixCreated: (mix: Mix) => void;
  onEditLyrics: (track: Track) => void;
  onFindLyrics: (track: Track) => void;
  findingLyrics: boolean;
  onOpenKaraoke: (track: Track) => void;
  onNavigate: (page: PageId) => void;
  refreshJobs: () => void;
  onToast: (kind: "success" | "error" | "info", title: string, message?: string) => void;
  preferredVoiceId?: string | null;
  focusVoiceTick?: number;
}

const TABS: Array<{ id: PanelTab; label: string; icon: typeof MicVocal }> = [
  { id: "record", label: "Record", icon: MicVocal },
  { id: "mix", label: "Mix", icon: Blend },
  { id: "voice", label: "My Voice", icon: WandSparkles },
];

export default function StudioPage({
  player,
  tracks,
  voices,
  mixes,
  jobs,
  health,
  search,
  onSeparate,
  onMixCreated,
  onEditLyrics,
  onFindLyrics,
  findingLyrics,
  onOpenKaraoke,
  onNavigate,
  refreshJobs,
  onToast,
  preferredVoiceId,
  focusVoiceTick,
}: Props) {
  const [tab, setTab] = useState<PanelTab>("record");
  const [vocalGainDb, setVocalGainDb] = useState(0);
  const [instGainDb, setInstGainDb] = useState(0);
  const track = player.track;
  const stripRef = useRef<HTMLDivElement | null>(null);
  const activeCardRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    // "Use in Studio" from the Voice Lab should land on the My Voice tab, not wherever we left off.
    if (focusVoiceTick) setTab("voice");
  }, [focusVoiceTick]);

  useEffect(() => {
    // Keep the selected song visible in the horizontal strip.
    activeCardRef.current?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [track?.id]);

  const recorder = useKaraokeRecorder({
    player,
    track,
    onMixCreated: (mix) => {
      onMixCreated(mix);
      onToast("success", "Your karaoke take is ready ✨", "Saved in My Mixes with download options.");
    },
    onError: (message) => onToast("error", "Recording hiccup", message),
  });

  const busyRecording = recorder.phase !== "idle";

  // Warn before closing the tab mid-take.
  useEffect(() => {
    if (!busyRecording) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [busyRecording]);

  useEffect(() => {
    if (!busyRecording) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (recorder.phase === "countdown" || recorder.phase === "recording")) {
        recorder.stop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busyRecording, recorder]);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q));
  }, [tracks, search]);

  const separationJob = track ? jobs.find((j) => j.type === "separate" && j.track_id === track.id && (j.status === "queued" || j.status === "running")) ?? null : null;
  const voiceReady = health?.engines.voice.seedvc_installed;

  return (
    <div className="studio">
      <div className="track-strip-wrap">
        <div className="track-strip" ref={stripRef} role="listbox" aria-label="Choose a song">
          {filteredTracks.map((t) => {
            const selected = t.id === track?.id;
            return (
              <button
                key={t.id}
                ref={selected ? activeCardRef : undefined}
                type="button"
                role="option"
                aria-selected={selected}
                className={cn("track-chip", selected && "is-selected")}
                onClick={() => {
                  if (t.id === track?.id) return;
                  if (busyRecording) {
                    onToast("info", "Hold that thought", "Finish or stop your current take before switching songs.");
                    return;
                  }
                  player.selectTrack(t.id);
                }}
              >
                <CoverArt seed={t.cover_seed} title={t.title} size={44} rounded={14} />
                <span className="track-chip__copy">
                  <strong>{t.title}</strong>
                  <span>
                    {t.artist} · {formatTime(t.duration)}
                  </span>
                </span>
                {t.has_instrumental && (
                  <span className="track-chip__flag" title="Instrumental ready">
                    <Sparkles size={12} />
                  </span>
                )}
              </button>
            );
          })}
          {filteredTracks.length === 0 && search.trim() && (
            <span className="track-strip__empty">No songs match “{search}”.</span>
          )}
          <button type="button" className="track-chip track-chip--add" onClick={() => onNavigate("library")}>
            <span className="track-chip__plus">
              <Plus size={18} />
            </span>
            <span className="track-chip__copy">
              <strong>Add a song</strong>
              <span>MP3, WAV, FLAC…</span>
            </span>
          </button>
        </div>
      </div>

      {track ? (
        <div className="studio__grid">
          <div className="studio__main">
            <PlayerCard player={player} onSeparate={(force) => onSeparate(track.id, force)} separationJob={separationJob} />
            <LyricsStage
              track={track}
              currentTime={player.currentTime}
              isPlaying={player.isPlaying}
              onSeek={player.seek}
              onEdit={() => onEditLyrics(track)}
              onAutoFind={() => onFindLyrics(track)}
              finding={findingLyrics}
              onOpenKaraoke={() => onOpenKaraoke(track)}
            />
          </div>

          <aside className="card studio-panel" aria-label="Studio tools">
            <div className="studio-panel__tabs" role="tablist" aria-label="Studio tools">
              {TABS.map((t) => {
                const Icon = t.icon;
                const on = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    className={cn("studio-panel__tab", on && "is-active", t.id === "record" && recorder.phase === "recording" && "is-live")}
                    onClick={() => setTab(t.id)}
                  >
                    <Icon size={15} />
                    <span>{t.label}</span>
                    {t.id === "record" && recorder.phase === "recording" && <i className="rec-dot rec-dot--xs" />}
                    {t.id === "voice" && voices.length > 0 && <i className="studio-panel__tab-dot" />}
                  </button>
                );
              })}
            </div>

            <div className="studio-panel__body" role="tabpanel">
              {tab === "record" && (
                <RecordTab
                  track={track}
                  player={player}
                  recorder={recorder}
                  vocalGainDb={vocalGainDb}
                  instGainDb={instGainDb}
                  onVocalGain={setVocalGainDb}
                  onInstGain={setInstGainDb}
                  onSeparate={() => onSeparate(track.id, false)}
                  onOpenMixes={() => onNavigate("mixes")}
                />
              )}
              {tab === "mix" && <MixTab track={track} onMixCreated={onMixCreated} onOpenMixes={() => onNavigate("mixes")} onError={(m) => onToast("error", "Mix didn't go through", m)} />}
              {tab === "voice" && (
                <VoiceTab
                  track={track}
                  voices={voices}
                  jobs={jobs}
                  mixes={mixes}
                  refreshJobs={refreshJobs}
                  onOpenVoiceLab={() => onNavigate("voice-lab")}
                  onOpenMixes={() => onNavigate("mixes")}
                  onError={(m) => onToast("error", "Couldn't start voice magic", m)}
                  preferredVoiceId={preferredVoiceId}
                />
              )}
            </div>

            <div className="studio-panel__foot">
              <span className={cn("status-dot", voiceReady ? "is-online" : "is-soft")} />
              {voiceReady ? "Seed-VC voice engine ready" : "Lite voice engine · Seed-VC unavailable"}
              <span className="studio-panel__foot-spark" aria-hidden="true">
                ✦
              </span>
            </div>
          </aside>
        </div>
      ) : (
        <div className="card stage-empty">
          <div className="empty-orb">
            <Sparkles size={28} />
          </div>
          <h2>Your stage is waiting for its first song</h2>
          <p>Import an MP3, WAV or FLAC — Vocolex finds lyrics, removes the singer's voice and gets you singing in seconds.</p>
          <button type="button" className="gradient-btn" onClick={() => onNavigate("library")}>
            <Plus size={17} /> Add your first song
          </button>
        </div>
      )}
    </div>
  );
}
