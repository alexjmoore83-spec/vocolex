import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { EngineHealth, Job, Mix, PageId, ToastMessage, Track, VoiceProfile } from "./types";
import { useStudioPlayer } from "./hooks/useStudioPlayer";
import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import Toasts from "./components/Toasts";
import LyricsModal from "./components/LyricsModal";
import KaraokeModal from "./components/KaraokeModal";
import StudioPage from "./pages/StudioPage";
import LibraryPage from "./pages/LibraryPage";
import MixesPage from "./pages/MixesPage";
import VoiceLabPage from "./pages/VoiceLabPage";
import { greeting } from "./lib/format";

const PAGE_PATHS: Record<PageId, string> = {
  studio: "/",
  library: "/library",
  mixes: "/mixes",
  "voice-lab": "/voice-lab",
};

function pageFromPath(pathname: string): PageId {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/library") return "library";
  if (p === "/mixes") return "mixes";
  if (p === "/voice-lab") return "voice-lab";
  return "studio";
}

export default function App() {
  const [page, setPage] = useState<PageId>(() => pageFromPath(window.location.pathname));
  const [tracks, setTracks] = useState<Track[]>([]);
  const [mixes, setMixes] = useState<Mix[]>([]);
  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [loaded, setLoaded] = useState({ tracks: false, mixes: false, voices: false });
  const [search, setSearch] = useState("");
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [lyricsModal, setLyricsModal] = useState<{ trackId: string; mode: "find" | "edit" } | null>(null);
  const [karaokeOpen, setKaraokeOpen] = useState(false);
  const [findingId, setFindingId] = useState<string | null>(null);
  const [preferredVoiceId, setPreferredVoiceId] = useState<string | null>(null);
  const [voiceFocusTick, setVoiceFocusTick] = useState(0);

  const timersRef = useRef<Map<string, number>>(new Map());
  const dismissToast = useCallback((id: string) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (kind: ToastMessage["kind"], title: string, message?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((list) => [...list.slice(-3), { id, kind, title, message }]);
      const timer = window.setTimeout(() => dismissToast(id), kind === "error" ? 7000 : 4800);
      timersRef.current.set(id, timer);
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  // ---------------------------------------------------------------- data loading
  const loadTracks = useCallback(async () => {
    try {
      const list = await api.tracks();
      setTracks(list);
      setLoaded((l) => (l.tracks ? l : { ...l, tracks: true }));
    } catch (err) {
      setLoaded((l) => (l.tracks ? l : { ...l, tracks: true }));
      console.warn("loadTracks failed", err);
    }
  }, []);

  const loadMixes = useCallback(async () => {
    try {
      const list = await api.mixes();
      setMixes(list);
      setLoaded((l) => (l.mixes ? l : { ...l, mixes: true }));
    } catch (err) {
      setLoaded((l) => (l.mixes ? l : { ...l, mixes: true }));
      console.warn("loadMixes failed", err);
    }
  }, []);

  const loadVoices = useCallback(async () => {
    try {
      const list = await api.voices();
      setVoices(list);
      setLoaded((l) => (l.voices ? l : { ...l, voices: true }));
    } catch (err) {
      setLoaded((l) => (l.voices ? l : { ...l, voices: true }));
      console.warn("loadVoices failed", err);
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const list = await api.jobs();
      setJobs(list);
      return list;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    void loadTracks();
    void loadMixes();
    void loadVoices();
    void loadJobs();
    api
      .health()
      .then(setHealth)
      .catch(() => {
        pushToast("error", "Can't reach the Vocolex server", "Make sure the backend is running, then refresh this page.");
      });
  }, [loadTracks, loadMixes, loadVoices, loadJobs, pushToast]);

  // ---------------------------------------------------------------- job polling
  const jobsRef = useRef<Job[]>([]);
  jobsRef.current = jobs;
  const refreshJobs = useCallback(() => {
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    const tick = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        const list = await api.jobs();
        if (cancelled) return;
        const prevById = new Map(jobsRef.current.map((j) => [j.id, j]));
        let needsTracks = false;
        let needsMixes = false;
        for (const job of list) {
          const prev = prevById.get(job.id);
          if (!prev) continue;
          const wasActive = prev.status === "queued" || prev.status === "running";
          const finished = job.status === "done" || job.status === "error";
          if (!wasActive || !finished) continue;
          const track = tracks.find((t) => t.id === job.track_id);
          if (job.status === "done") {
            if (job.type === "separate") {
              needsTracks = true;
              const cached = job.result && (job.result as { cached?: boolean }).cached;
              if (!cached) {
                const fallback = job.result && (job.result as { engine?: string }).engine === "dsp-fallback";
                pushToast(
                  "success",
                  fallback ? "Instrumental ready (Quick DSP)" : "Instrumental is ready ✨",
                  track
                    ? `“${track.title}” now has an instrumental and acapella. Open Record in the Studio to sing along.`
                    : "Open the Studio to sing along with the instrumental.",
                );
              }
            } else if (job.type === "ai_voice") {
              needsTracks = true;
              needsMixes = true;
              const engine = (job.result as { engine?: string } | null)?.engine;
              pushToast(
                "success",
                engine === "timbre-lite" ? "Your voice take is ready (Lite timbre match)" : "Your voice is ready ✨",
                track
                  ? `“${track.title}” in your voice is saved in My Mixes with MP3 & WAV downloads.`
                  : "Find it in My Mixes with MP3 & WAV downloads.",
              );
            }
          } else if (job.status === "error") {
            if (job.type === "separate" || job.type === "ai_voice") needsTracks = true;
            pushToast(
              "error",
              job.type === "ai_voice" ? "Your voice run didn't finish" : "Vocal removal failed",
              job.error || "Something went wrong. Please try again.",
            );
          }
        }
        setJobs(list);
        if (needsTracks) void loadTracks();
        if (needsMixes) void loadMixes();
      } catch {
        /* transient network hiccup — try again next tick */
      } finally {
        busy = false;
      }
    };
    const id = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [tracks, loadTracks, loadMixes, pushToast]);

  // Refresh engine health when it's missing, and occasionally otherwise.
  useEffect(() => {
    if (health) return;
    const id = window.setInterval(() => {
      api
        .health()
        .then(setHealth)
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(id);
  }, [health]);

  // ---------------------------------------------------------------- routing
  const navigate = useCallback((next: PageId) => {
    if (next === page) return;
    setPage(next);
    const path = PAGE_PATHS[next];
    if (window.location.pathname !== path) window.history.pushState({ page: next }, "", path);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [page]);

  useEffect(() => {
    const onPop = () => {
      setPage(pageFromPath(window.location.pathname));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    document.title =
      page === "studio"
        ? "Vocolex · Your karaoke & voice studio"
        : page === "library"
          ? "Library · Vocolex"
          : page === "mixes"
            ? "My Mixes · Vocolex"
            : "Voice Lab · Vocolex";
  }, [page]);

  // ---------------------------------------------------------------- player
  const player = useStudioPlayer(tracks, (message) => pushToast("error", "Playback hiccup", message));

  // ---------------------------------------------------------------- handlers
  const handlePlayFromLibrary = useCallback(
    (track: Track) => {
      player.selectTrack(track.id, { autoplay: true });
      navigate("studio");
      const hasLyrics = track.lyrics.length > 0;
      if (track.has_instrumental) {
        pushToast("info", `“${track.title}” is on stage`, hasLyrics ? "Press Record to sing along with the synced lyrics." : "Add lyrics so you can follow along while you sing.");
      } else {
        pushToast("info", `“${track.title}” is on stage`, "Press “Remove singer's voice” to unlock instrumental, karaoke and My Voice.");
      }
    },
    [player, navigate, pushToast],
  );

  const handleSeparate = useCallback(
    async (trackId: string, force = false) => {
      try {
        const job = await api.separateTrack(trackId, "demucs", force);
        await loadJobs();
        if (job.status === "done") {
          await loadTracks();
          const cached = job.result && (job.result as { cached?: boolean }).cached;
          if (cached) pushToast("info", "Instrumental is already ready ✨", "This song already has AI stems. Choose Record in the Studio to sing along.");
        } else if (job.status === "error") {
          pushToast("error", "Vocal removal failed", job.error || "Please try again.");
          await loadTracks();
        }
      } catch (err) {
        pushToast("error", "Couldn't start vocal removal", err instanceof Error ? err.message : undefined);
      }
    },
    [loadJobs, loadTracks, pushToast],
  );

  const handleDeleteTrack = useCallback(
    async (track: Track) => {
      const ok = window.confirm(
        `Delete “${track.title}” from your library?\n\nThis removes the song, its lyrics and its instrumental from this Mac. Mixes you already made stay in My Mixes.`,
      );
      if (!ok) return;
      try {
        await api.deleteTrack(track.id);
        setTracks((list) => list.filter((t) => t.id !== track.id));
        pushToast("info", `Removed “${track.title}”`, "The song and its stems were deleted from this Mac.");
        void loadTracks();
      } catch (err) {
        pushToast("error", "Couldn't delete that song", err instanceof Error ? err.message : undefined);
      }
    },
    [loadTracks, pushToast],
  );

  const handleDeleteMix = useCallback(
    async (mix: Mix) => {
      try {
        await api.deleteMix(mix.id);
        setMixes((list) => list.filter((m) => m.id !== mix.id));
        pushToast("info", `Deleted “${mix.title}”`, "The mix files were removed from this Mac.");
      } catch (err) {
        pushToast("error", "Couldn't delete that mix", err instanceof Error ? err.message : undefined);
      }
    },
    [pushToast],
  );

  const handleMixCreated = useCallback(
    (mix: Mix) => {
      setMixes((list) => (list.some((m) => m.id === mix.id) ? list : [mix, ...list]));
      void loadMixes();
    },
    [loadMixes],
  );

  const handleTrackUpdated = useCallback((track: Track) => {
    setTracks((list) => list.map((t) => (t.id === track.id ? { ...track } : t)));
  }, []);

  const findLyrics = useCallback(
    async (track: Track) => {
      if (findingId) return;
      setFindingId(track.id);
      try {
        const res = await api.lyricsAuto(track.id);
        setTracks((list) => list.map((t) => (t.id === track.id ? { ...res.track } : t)));
        pushToast(
          "success",
          res.matched.synced ? "Synced lyrics found ✨" : "Lyrics found & auto-timed",
          `${res.matched.track_name} — ${res.matched.artist_name}. ${res.matched.synced ? "They'll follow along line by line as the song plays." : "No timestamps in this match, so lines were spread evenly across the song."}`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : "Lyric search failed.";
        pushToast("info", "Let's find the lyrics together", message);
        setLyricsModal({ trackId: track.id, mode: "find" });
      } finally {
        setFindingId(null);
      }
    },
    [findingId, pushToast],
  );

  const openKaraoke = useCallback((track: Track) => {
    if (player.track?.id !== track.id) player.selectTrack(track.id);
    setKaraokeOpen(true);
  }, [player]);

  const openLyrics = useCallback((track: Track, mode: "find" | "edit" = "edit") => {
    setLyricsModal({ trackId: track.id, mode });
  }, []);

  const handleSearchSubmit = useCallback(() => {
    if (page === "studio" || page === "voice-lab") navigate("library");
  }, [page, navigate]);

  const goStudio = useCallback(
    (voiceId?: string) => {
      if (voiceId) {
        setPreferredVoiceId(voiceId);
        setVoiceFocusTick((n) => n + 1);
      }
      navigate("studio");
    },
    [navigate],
  );

  const modalTrack = useMemo(() => (lyricsModal ? tracks.find((t) => t.id === lyricsModal.trackId) ?? null : null), [lyricsModal, tracks]);
  const counts = useMemo(() => ({ tracks: tracks.length, mixes: mixes.length, voices: voices.length }), [tracks.length, mixes.length, voices.length]);
  const greetingText = useMemo(() => greeting(), []);

  return (
    <div className="app">
      <div className="bg-decor" aria-hidden="true">
        <span className="bg-blob bg-blob--a" />
        <span className="bg-blob bg-blob--b" />
        <span className="bg-blob bg-blob--c" />
        <span className="bg-blob bg-blob--d" />
        <span className="bg-grid" />
        <span className="bg-spark bg-spark--a">✦</span>
        <span className="bg-spark bg-spark--b">✧</span>
        <span className="bg-spark bg-spark--c">✦</span>
        <span className="bg-spark bg-spark--d">✧</span>
      </div>

      <Sidebar page={page} onNavigate={navigate} counts={counts} health={health} />

      <div className="main">
        <TopBar greetingText={greetingText} page={page} search={search} onSearchChange={setSearch} onSearchSubmit={handleSearchSubmit} jobs={jobs} tracks={tracks} />
        <main className="content">
          {/* Studio stays mounted so recordings and settings survive a quick trip to the Library. */}
          <div hidden={page !== "studio"}>
            <StudioPage
              player={player}
              tracks={tracks}
              voices={voices}
              mixes={mixes}
              jobs={jobs}
              health={health}
              search={search}
              onSeparate={(id, force) => void handleSeparate(id, force)}
              onMixCreated={handleMixCreated}
              onEditLyrics={(t) => openLyrics(t, "edit")}
              onFindLyrics={(t) => void findLyrics(t)}
              findingLyrics={findingId !== null}
              onOpenKaraoke={openKaraoke}
              onNavigate={navigate}
              refreshJobs={refreshJobs}
              onToast={pushToast}
              preferredVoiceId={preferredVoiceId}
              focusVoiceTick={voiceFocusTick}
            />
          </div>
          {page === "library" && (
            <LibraryPage
              tracks={tracks}
              jobs={jobs}
              loaded={loaded.tracks}
              search={search}
              onPlay={handlePlayFromLibrary}
              onSeparate={(id, force) => void handleSeparate(id, force)}
              onEditLyrics={(t) => openLyrics(t, "edit")}
              onFindLyrics={(t) => void findLyrics(t)}
              findingId={findingId}
              onDelete={(t) => void handleDeleteTrack(t)}
              onRefresh={() => void loadTracks()}
              onToast={pushToast}
            />
          )}
          {page === "mixes" && (
            <MixesPage mixes={mixes} loaded={loaded.mixes} search={search} onDelete={(m) => void handleDeleteMix(m)} onGoStudio={() => navigate("studio")} onMixUpdate={(updated) => setMixes((list) => list.map((m) => (m.id === updated.id ? updated : m)))} />
          )}
          {page === "voice-lab" && (
            <VoiceLabPage
              voices={voices}
              health={health}
              loaded={loaded.voices}
              onRefresh={() => void loadVoices()}
              onGoStudio={goStudio}
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      <LyricsModal
        track={modalTrack}
        mode={lyricsModal?.mode ?? "edit"}
        onClose={() => setLyricsModal(null)}
        onUpdated={handleTrackUpdated}
        onToast={pushToast}
      />

      {karaokeOpen && player.track && <KaraokeModal track={player.track} player={player} onClose={() => setKaraokeOpen(false)} />}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
