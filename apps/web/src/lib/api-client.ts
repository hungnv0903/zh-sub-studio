import { readAuthToken } from './auth-storage';
import type {
  AsrEngineMode,
  AuthResponse,
  AuthUser,
  GlossaryEntry,
  ProjectDetail,
  ProjectSummary,
  PronounRule,
  ResolvedSocialVideo,
  RewriteOption,
  SeriesItem,
  SourceLanguage,
  StudioConfigSnapshot,
  TargetLanguage,
  TranslationPresetId,
  TranslationProgressEvent,
  YoutubeFormat,
  YoutubeMetadata,
  YoutubeTone,
} from './types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') || 'http://localhost:4000';

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  keys?: { geminiApiKey?: string; groqApiKey?: string },
  options?: { skipAuth?: boolean },
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!options?.skipAuth) {
    const token = readAuthToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (keys?.geminiApiKey?.trim()) {
    headers.set('x-gemini-api-key', keys.geminiApiKey.trim());
  }
  if (keys?.groqApiKey?.trim()) {
    headers.set('x-groq-api-key', keys.groqApiKey.trim());
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (!response.ok) {
    if (response.status === 401 && !options?.skipAuth) {
      unauthorizedHandler?.();
    }
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        message = body.message.join(', ');
      } else if (typeof body.message === 'string') {
        message = body.message;
      }
    } catch {
      // Keep default status message
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  register(email: string, password: string): Promise<AuthResponse> {
    return requestJson<AuthResponse>(
      '/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      },
      undefined,
      { skipAuth: true },
    );
  },

  login(email: string, password: string): Promise<AuthResponse> {
    return requestJson<AuthResponse>(
      '/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      },
      undefined,
      { skipAuth: true },
    );
  },

  me(): Promise<AuthUser> {
    return requestJson<AuthUser>('/auth/me');
  },

  listSeries(): Promise<SeriesItem[]> {
    return requestJson<SeriesItem[]>('/series');
  },

  createSeries(payload: {
    title: string;
    preset: TranslationPresetId;
    glossary?: GlossaryEntry[];
    pronounRules?: PronounRule[];
  }): Promise<SeriesItem> {
    return requestJson<SeriesItem>('/series', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  updateSeries(
    id: string,
    payload: Partial<{
      title: string;
      preset: TranslationPresetId;
      glossary: GlossaryEntry[];
      pronounRules: PronounRule[];
    }>,
  ): Promise<SeriesItem> {
    return requestJson<SeriesItem>(`/series/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  listProjects(): Promise<ProjectSummary[]> {
    return requestJson<ProjectSummary[]>('/projects');
  },

  getProject(id: string): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${encodeURIComponent(id)}`);
  },

  uploadProject(params: {
    file: File;
    title?: string;
    preset: TranslationPresetId;
    sourceLanguage?: SourceLanguage;
    targetLanguage?: TargetLanguage;
    seriesId?: string;
  }): Promise<ProjectDetail> {
    const formData = new FormData();
    formData.append('file', params.file);
    if (params.title?.trim()) {
      formData.append('title', params.title.trim());
    }
    formData.append('preset', params.preset);
    if (params.sourceLanguage) {
      formData.append('sourceLanguage', params.sourceLanguage);
    }
    if (params.targetLanguage) {
      formData.append('targetLanguage', params.targetLanguage);
    }
    if (params.seriesId) {
      formData.append('seriesId', params.seriesId);
    }

    return requestJson<ProjectDetail>('/projects/upload', {
      method: 'POST',
      body: formData,
    });
  },

  uploadFromAudio(
    params: {
      audioFile: File;
      title?: string;
      preset: TranslationPresetId;
      sourceLanguage?: SourceLanguage;
      targetLanguage?: TargetLanguage;
      seriesId?: string;
      asrEngine?: Exclude<AsrEngineMode, 'tinyasr'>;
    },
    groqApiKey?: string,
    geminiApiKey?: string,
  ): Promise<ProjectDetail> {
    const formData = new FormData();
    formData.append('audio', params.audioFile);
    if (params.title?.trim()) {
      formData.append('title', params.title.trim());
    }
    formData.append('preset', params.preset);
    if (params.sourceLanguage) {
      formData.append('sourceLanguage', params.sourceLanguage);
    }
    if (params.targetLanguage) {
      formData.append('targetLanguage', params.targetLanguage);
    }
    if (params.seriesId) {
      formData.append('seriesId', params.seriesId);
    }
    if (params.asrEngine) {
      formData.append('asrEngine', params.asrEngine);
    }

    return requestJson<ProjectDetail>(
      '/projects/from-audio',
      {
        method: 'POST',
        body: formData,
      },
      { groqApiKey, geminiApiKey },
    );
  },

  createFromTranscript(
    params: {
      title?: string;
      originalFilename?: string;
      preset: TranslationPresetId;
      sourceLanguage?: SourceLanguage;
      targetLanguage?: TargetLanguage;
      detectedLanguage?: string;
      seriesId?: string;
      runResegment?: boolean;
      words: Array<{ word: string; start: number; end: number }>;
    },
    geminiApiKey?: string,
  ): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(
      '/projects/from-transcript',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      },
      { geminiApiKey },
    );
  },

  rescueAudioRange(
    projectId: string,
    params: {
      audioFile: File;
      startOffsetMs: number;
      endOffsetMs?: number;
      engine?: 'fast' | 'accurate' | 'gemini';
      mode?: 'merge' | 'replace';
      sourceLanguage?: SourceLanguage;
    },
    groqApiKey?: string,
    geminiApiKey?: string,
  ): Promise<{
    project: ProjectDetail;
    addedCount: number;
    provider: 'groq' | 'gemini';
    model: string;
  }> {
    const formData = new FormData();
    formData.append('audio', params.audioFile);
    formData.append('startOffsetMs', String(Math.max(0, Math.round(params.startOffsetMs))));
    if (typeof params.endOffsetMs === 'number' && params.endOffsetMs > params.startOffsetMs) {
      formData.append('endOffsetMs', String(Math.round(params.endOffsetMs)));
    }
    if (params.engine) {
      formData.append('engine', params.engine);
    }
    if (params.mode) {
      formData.append('mode', params.mode);
    }
    if (params.sourceLanguage) {
      formData.append('sourceLanguage', params.sourceLanguage);
    }

    return requestJson<{
      project: ProjectDetail;
      addedCount: number;
      provider: 'groq' | 'gemini';
      model: string;
    }>(
      `/projects/${encodeURIComponent(projectId)}/asr-range`,
      {
        method: 'POST',
        body: formData,
      },
      { groqApiKey, geminiApiKey },
    );
  },

  updateProjectMeta(
    id: string,
    payload: Partial<{
      title: string;
      preset: TranslationPresetId;
      sourceLanguage: SourceLanguage;
      targetLanguage: TargetLanguage;
      glossary: GlossaryEntry[];
      pronounRules: PronounRule[];
      studioConfig: StudioConfigSnapshot;
      youtubeMetadata: YoutubeMetadata;
    }>,
  ): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  saveCues(
    id: string,
    cues: Array<{
      id: number;
      vi: string;
      startTime?: string;
      endTime?: string;
      startMs?: number;
      endMs?: number;
      disabled?: boolean;
    }>,
  ): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(
      `/projects/${encodeURIComponent(id)}/cues`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cues }),
      },
    );
  },

  replaceCues(
    id: string,
    cues: Array<{
      id: number;
      startTime: string;
      endTime: string;
      startMs: number;
      endMs: number;
      zh: string;
      vi?: string;
      disabled?: boolean;
    }>,
  ): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(
      `/projects/${encodeURIComponent(id)}/cues`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cues }),
      },
    );
  },

  resegmentProject(
    id: string,
    byokApiKey?: string,
  ): Promise<{
    project: ProjectDetail;
    applied: boolean;
    beforeCount: number;
    afterCount: number;
  }> {
    return requestJson(
      `/projects/${encodeURIComponent(id)}/resegment`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
      { geminiApiKey: byokApiKey },
    );
  },

  deleteProject(id: string): Promise<{ deleted: true; id: string }> {
    return requestJson(`/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  extractGlossary(
    id: string,
    preset: TranslationPresetId,
    byokApiKey?: string,
  ): Promise<{ glossary: GlossaryEntry[] }> {
    return requestJson(
      `/projects/${encodeURIComponent(id)}/glossary/extract`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset, maxEntries: 30 }),
      },
      { geminiApiKey: byokApiKey },
    );
  },

  startTranslation(
    id: string,
    preset: TranslationPresetId,
    byokApiKey?: string,
  ): Promise<{ jobId: string; projectId: string; status: 'queued'; totalChunks: number }> {
    return requestJson(
      `/projects/${encodeURIComponent(id)}/translate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset }),
      },
      { geminiApiKey: byokApiKey },
    );
  },

  batchTranslate(
    projectIds: string[],
    preset: TranslationPresetId | undefined,
    byokApiKey?: string,
  ): Promise<{ queuedCount: number }> {
    return requestJson(
      '/projects/batch-translate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectIds, preset }),
      },
      { geminiApiKey: byokApiKey },
    );
  },

  rewriteCue(
    projectId: string,
    cueId: number,
    preset: TranslationPresetId,
    byokApiKey?: string,
  ): Promise<{ cueId: number; options: RewriteOption[] }> {
    return requestJson(
      `/projects/${encodeURIComponent(projectId)}/cues/${cueId}/rewrite`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset }),
      },
      { geminiApiKey: byokApiKey },
    );
  },

  generateYoutubeMetadata(
    projectId: string,
    payload: {
      format?: YoutubeFormat;
      tone?: YoutubeTone;
    },
    byokApiKey?: string,
  ): Promise<{ youtubeMetadata: YoutubeMetadata }> {
    return requestJson(
      `/projects/${encodeURIComponent(projectId)}/youtube-metadata`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      { geminiApiKey: byokApiKey },
    );
  },

  extractOcrFrames(
    frames: Array<{ timestampMs: number; imageBase64: string; mimeType?: string }>,
    intervalMs: number,
    geminiApiKey?: string,
  ): Promise<{
    cues: Array<{
      id: number;
      startTime: string;
      endTime: string;
      startMs: number;
      endMs: number;
      zh: string;
    }>;
  }> {
    return requestJson(
      '/ocr/extract-frames',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frames, intervalMs }),
      },
      { geminiApiKey },
    );
  },

  async synthesizeDubbingWithMeta(
    payload: {
      text: string;
      voice: string;
      ratePercent?: number;
      pitchHz?: number;
      allowFallback?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<{ blob: Blob; provider: string }> {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    const token = readAuthToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(`${API_BASE_URL}/dubbing/synthesize`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      if (response.status === 401) {
        unauthorizedHandler?.();
      }
      let message = `TTS HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { message?: string | string[] };
        if (typeof body.message === 'string') message = body.message;
        else if (Array.isArray(body.message)) message = body.message.join(', ');
      } catch {
        // Keep status error
      }
      throw new Error(message);
    }
    const provider = response.headers.get('X-Dubbing-Provider') ?? 'edge';
    const blob = await response.blob();
    return { blob, provider };
  },

  async synthesizeDubbing(
    payload: {
      text: string;
      voice: string;
      ratePercent?: number;
      pitchHz?: number;
      allowFallback?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<Blob> {
    const { blob } = await this.synthesizeDubbingWithMeta(payload, signal);
    return blob;
  },

  resolveSocialVideo(url: string): Promise<ResolvedSocialVideo> {
    return requestJson<ResolvedSocialVideo>('/downloader/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  },

  getSocialStreamUrl(downloadUrl: string, filename: string): string {
    const token = readAuthToken();
    const params = new URLSearchParams({
      downloadUrl,
      filename,
    });
    if (token) {
      params.set('token', token);
    }
    return `${API_BASE_URL}/downloader/stream?${params.toString()}`;
  },

  async downloadSocialVideoFile(params: {
    downloadUrl: string;
    filename: string;
    signal?: AbortSignal;
    onProgress?: (
      percent: number,
      loadedBytes: number,
      totalBytes: number,
      speedBytesPerSec: number,
    ) => void;
  }): Promise<File> {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    const token = readAuthToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(`${API_BASE_URL}/downloader/download`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        downloadUrl: params.downloadUrl,
        filename: params.filename,
      }),
      signal: params.signal,
    });

    if (!response.ok) {
      if (response.status === 401) {
        unauthorizedHandler?.();
      }
      let message = `Tải video thất bại (HTTP ${response.status})`;
      try {
        const body = (await response.json()) as { message?: string | string[] };
        if (typeof body.message === 'string') message = body.message;
        else if (Array.isArray(body.message)) message = body.message.join(', ');
      } catch {
        // Keep status message
      }
      throw new Error(message);
    }

    const totalHeader = response.headers.get('content-length');
    const totalBytes = totalHeader ? Number(totalHeader) : 0;

    if (!response.body) {
      const blob = await response.blob();
      params.onProgress?.(100, blob.size, blob.size, 0);
      return new File([blob], params.filename, { type: 'video/mp4' });
    }

    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let loadedBytes = 0;
    const startedAt = performance.now();
    let lastEmitAt = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(new Uint8Array(value));
        loadedBytes += value.byteLength;
        const now = performance.now();
        if (now - lastEmitAt >= 150) {
          lastEmitAt = now;
          const elapsedSec = Math.max(0.2, (now - startedAt) / 1000);
          const speed = loadedBytes / elapsedSec;
          const pct =
            totalBytes > 0
              ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100))
              : Math.min(92, Math.round((loadedBytes / (12 * 1024 * 1024)) * 90));
          params.onProgress?.(pct, loadedBytes, totalBytes, speed);
        }
      }
    }

    const totalElapsed = Math.max(0.1, (performance.now() - startedAt) / 1000);
    params.onProgress?.(
      100,
      loadedBytes,
      totalBytes || loadedBytes,
      loadedBytes / totalElapsed,
    );
    const blob = new Blob(chunks, { type: 'video/mp4' });
    return new File([blob], params.filename, { type: 'video/mp4' });
  },

  getExportUrl(projectId: string, format: 'srt' | 'ass'): string {
    const token = readAuthToken();
    const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
    return `${API_BASE_URL}/projects/${encodeURIComponent(projectId)}/export?format=${format}${tokenParam}`;
  },

  subscribeProjectEvents(
    projectId: string,
    onEvent: (event: TranslationProgressEvent) => void,
    onError?: () => void,
  ): () => void {
    const token = readAuthToken();
    const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
    const source = new EventSource(
      `${API_BASE_URL}/projects/${encodeURIComponent(projectId)}/events${tokenParam}`,
    );

    source.onmessage = (messageEvent) => {
      try {
        const payload = JSON.parse(messageEvent.data) as TranslationProgressEvent;
        onEvent(payload);
      } catch {
        // Ignore malformed SSE frames
      }
    };

    source.onerror = () => {
      onError?.();
    };

    return () => {
      source.close();
    };
  },
};
