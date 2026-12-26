import type {
  EngineHealth,
  Job,
  LyricsCandidate,
  Mix,
  RemixParams,
  Track,
  VoiceProfile,
} from "./types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`;
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") message = data.detail;
    else if (Array.isArray(data?.detail) && data.detail[0]?.msg) message = data.detail[0].msg;
    else if (typeof data?.message === "string") message = data.message;
  } catch {
    /* ignore */
  }
  return new ApiError(message, res.status);
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, options);
  } catch {
    throw new ApiError("Can't reach the Vocolex server. Is it still running?", 0);
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

/** Upload via XHR so we can show real progress for songs & recordings. */
function xhrUpload<T>(path: string, form: FormData, onProgress?: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    xhr.responseType = "text";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onerror = () => reject(new ApiError("Upload failed. Check that the server is running and try again.", 0));
    xhr.onload = () => {
      let data: any = null;
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
      } else {
        const detail = data?.detail;
        const msg =
          typeof detail === "string"
            ? detail
            : Array.isArray(detail) && detail[0]?.msg
              ? detail[0].msg
              : `Upload failed (${xhr.status})`;
        reject(new ApiError(msg, xhr.status));
      }
    };
    xhr.send(form);
  });
}

export const api = {
  health: () => request<EngineHealth>("/api/health"),
  tracks: () => request<Track[]>("/api/tracks"),
  mixes: () => request<Mix[]>("/api/mixes"),
  voices: () => request<VoiceProfile[]>("/api/voices"),
  jobs: () => request<Job[]>("/api/jobs?limit=20"),

  uploadTrack: (
    file: File,
    meta: { title?: string; artist?: string; autoLyrics?: boolean },
    onProgress?: (pct: number) => void,
  ) => {
    const form = new FormData();
    form.append("file", file, file.name);
    form.append("title", meta.title ?? "");
    form.append("artist", meta.artist ?? "");
    form.append("auto_lyrics", String(meta.autoLyrics ?? true));
    return xhrUpload<Track>("/api/tracks", form, onProgress);
  },

  updateTrack: (trackId: string, fields: { title?: string; artist?: string }) =>
    request<Track>(`/api/tracks/${trackId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    }),

  deleteTrack: (trackId: string) =>
    request<{ ok: boolean }>(`/api/tracks/${trackId}`, { method: "DELETE" }),

  separateTrack: (trackId: string, engine: "demucs" | "dsp" = "demucs", force = false) =>
    request<Job>(`/api/tracks/${trackId}/separate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ engine, force }),
    }),

  lyricsCandidates: (trackId: string, q?: string) => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    return request<{ candidates: LyricsCandidate[] }>(`/api/tracks/${trackId}/lyrics/candidates${qs}`);
  },

  lyricsAuto: (trackId: string, query?: string) =>
    request<{ track: Track; matched: { track_name: string; artist_name: string; synced: boolean } }>(
      `/api/tracks/${trackId}/lyrics/auto`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: query ?? null }),
      },
    ),

  saveLyrics: (trackId: string, text: string, source = "Custom") =>
    request<Track>(`/api/tracks/${trackId}/lyrics`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, source }),
    }),

  createMix: (
    trackId: string,
    blob: Blob,
    filename: string,
    opts: {
      kind: "karaoke" | "import" | "custom";
      title?: string;
      vocalGainDb?: number;
      instGainDb?: number;
      offsetMs?: number;
      autoAlign?: boolean;
      polish?: boolean;
    },
    onProgress?: (pct: number) => void,
  ) => {
    const form = new FormData();
    form.append("file", blob, filename);
    form.append("kind", opts.kind);
    form.append("title", opts.title ?? "");
    form.append("vocal_gain_db", String(opts.vocalGainDb ?? 0));
    form.append("inst_gain_db", String(opts.instGainDb ?? 0));
    form.append("offset_ms", String(opts.offsetMs ?? 0));
    form.append("auto_align", String(opts.autoAlign ?? false));
    form.append("polish", String(opts.polish ?? true));
    return xhrUpload<Mix>(`/api/tracks/${trackId}/mixes`, form, onProgress);
  },

  deleteMix: (mixId: string) => request<{ ok: boolean }>(`/api/mixes/${mixId}`, { method: "DELETE" }),

  createVoice: (name: string, blob: Blob, filename: string, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append("name", name);
    form.append("file", blob, filename);
    return xhrUpload<VoiceProfile>("/api/voices", form, onProgress);
  },

  deleteVoice: (voiceId: string) => request<{ ok: boolean }>(`/api/voices/${voiceId}`, { method: "DELETE" }),

  startVoiceJob: (
    trackId: string,
    body: { voice_id: string; steps?: number; cfg?: number; vocal_gain_db?: number; inst_gain_db?: number; title?: string },
  ) =>
    request<Job>(`/api/tracks/${trackId}/voice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  remixMix: (mixId: string, params: RemixParams) =>
    request<Mix>(`/api/mixes/${mixId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    }),
};
