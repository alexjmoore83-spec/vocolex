export type PageId = "studio" | "library" | "mixes" | "voice-lab";
export type Variant = "original" | "instrumental" | "vocals";

export interface LyricLine {
  start: number;
  end: number;
  text: string;
}

export interface JobLite {
  job_id: string;
  status: string;
  progress: number;
  stage: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  duration: number;
  created_at: string;
  lyrics: LyricLine[];
  lyrics_synced: boolean;
  lyrics_source: string | null;
  has_instrumental: boolean;
  has_vocals: boolean;
  separation_engine: string | null;
  separated_at: string | null;
  separation: JobLite | null;
  ai_job: JobLite | null;
  wave: number[];
  inst_wave: number[];
  vocal_wave: number[];
  cover_seed: number;
  is_demo: boolean;
  bpm: number | null;
  original_url: string;
  instrumental_url: string | null;
  vocals_url: string | null;
}

export type MixKind = "karaoke" | "import" | "custom" | "ai_voice";

export interface Mix {
  id: string;
  track_id: string | null;
  track_title: string | null;
  artist: string | null;
  title: string;
  kind: MixKind;
  duration: number;
  created_at: string;
  wave: number[];
  vocal_wave: number[] | null;
  vocal_gain_db: number;
  inst_gain_db: number;
  offset_ms: number;
  voice_id: string | null;
  voice_name: string | null;
  engine: string | null;
  settings: Record<string, unknown>;
  audio_url: string;
  vocal_url: string | null;
  download_url: string;
}

export interface RemixParams {
  vocal_gain_db?: number;
  inst_gain_db?: number;
  key_semitones?: number;
  clarity?: number;
  natural?: number;
}

export interface VoiceProfile {
  id: string;
  name: string;
  duration: number;
  created_at: string;
  note: string | null;
  wave: number[];
  sample_url: string;
}

export type JobStatus = "queued" | "running" | "done" | "error";

export interface Job {
  id: string;
  type: "separate" | "ai_voice" | string;
  status: JobStatus;
  progress: number;
  stage: string;
  track_id: string | null;
  voice_id: string | null;
  mix_id: string | null;
  error: string | null;
  result: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface EngineHealth {
  status: string;
  app: string;
  version: string;
  engines: {
    ffmpeg: boolean;
    separation: { installed: boolean; model: string; name: string; fallback: string };
    voice: { seedvc_installed: boolean; name: string; engine: string; note: string };
    lyrics: { provider: string; url: string };
  };
}

export interface LyricsCandidate {
  id: number | null;
  track_name: string;
  artist_name: string;
  album_name: string;
  duration: number;
  synced: boolean;
  instrumental: boolean;
  text: string;
}

export interface ToastMessage {
  id: string;
  kind: "success" | "error" | "info";
  title: string;
  message?: string;
}
