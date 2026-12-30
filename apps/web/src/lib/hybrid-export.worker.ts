/// <reference lib="esnext" />

import {
  exportVideoWithMediabunny,
  MediabunnyUnsupportedCodecError,
} from './mediabunny-exporter';
import type {
  ExportFpsMode,
  ExportResolutionPreset,
} from './export-render-helpers';
import type {
  BlurBoxConfig,
  DubbingConfig,
  FfmpegDuckedInterval,
  OverlayConfig,
  SubtitleStyle,
  VideoEditConfig,
} from './subtitle-style';
import type { SubtitleCue } from './types';

export interface HybridWorkerStartPayload {
  runId: number;
  videoFile: File;
  logoFile: File | null;
  dubbingBlob: Blob | null;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  quality: 'high' | 'balanced';
  resolution: ExportResolutionPreset;
  fpsMode: ExportFpsMode;
  fontUrl?: string;
}

export type HybridWorkerRequest =
  | { type: 'start'; payload: HybridWorkerStartPayload }
  | { type: 'cancel'; runId: number };

export type HybridWorkerResponse =
  | {
      type: 'progress';
      runId: number;
      percent: number;
      stage: string;
      fps?: number;
      etaSeconds?: number;
    }
  | {
      type: 'done';
      runId: number;
      buffer: ArrayBuffer;
      audioIncluded: boolean;
      encodedFrames: number;
      avgFps: number;
    }
  | {
      type: 'error';
      runId: number;
      message: string;
      unsupportedCodec: boolean;
      aborted: boolean;
    };

interface WorkerGlobalLike {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<HybridWorkerRequest>) => void,
  ) => void;
  postMessage: (
    message: HybridWorkerResponse,
    transfer?: Transferable[],
  ) => void;
  fonts?: FontFaceSet;
}

const workerScope = self as unknown as WorkerGlobalLike;

const SYSTEM_FONTS = new Set([
  'arial',
  'helvetica',
  'segoe ui',
  'roboto',
  'sans-serif',
  'serif',
  'monospace',
  'georgia',
  'verdana',
  'tahoma',
  'times new roman',
]);

const loadedFontKeys = new Set<string>();
let activeRunId: number | null = null;
let activeAbortController: AbortController | null = null;

async function ensureWorkerFontLoaded(
  fontFamily: string,
  fontUrl?: string,
): Promise<void> {
  if (!fontUrl || !workerScope.fonts || typeof FontFace === 'undefined') {
    return;
  }
  const primaryName = fontFamily
    .split(',')[0]
    ?.replace(/["']/g, '')
    .trim();
  if (!primaryName || SYSTEM_FONTS.has(primaryName.toLowerCase())) {
    return;
  }

  const cacheKey = `${primaryName}|${fontUrl}`;
  if (loadedFontKeys.has(cacheKey)) {
    return;
  }

  try {
    const face = new FontFace(primaryName, `url(${fontUrl})`, {
      weight: '700',
    });
    const loaded = await face.load();
    workerScope.fonts.add(loaded);
    loadedFontKeys.add(cacheKey);
  } catch {
    // Non-fatal: system fallback font still renders Vietnamese cleanly
  }
}

workerScope.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    if (activeRunId === msg.runId && activeAbortController) {
      activeAbortController.abort();
    }
    return;
  }

  if (msg.type !== 'start') return;

  const payload = msg.payload;
  activeRunId = payload.runId;
  const controller = new AbortController();
  activeAbortController = controller;

  void (async () => {
    let logoBitmap: ImageBitmap | null = null;
    try {
      await ensureWorkerFontLoaded(payload.style.fontFamily, payload.fontUrl);
      if (payload.logoFile) {
        logoBitmap = await createImageBitmap(payload.logoFile);
      }

      const result = await exportVideoWithMediabunny({
        videoFile: payload.videoFile,
        logoImage: logoBitmap,
        dubbingBlob: payload.dubbingBlob,
        dubbingConfig: payload.dubbingConfig,
        duckedIntervals: payload.duckedIntervals,
        cues: payload.cues,
        style: payload.style,
        blurBox: payload.blurBox,
        videoEdit: payload.videoEdit,
        overlay: payload.overlay,
        quality: payload.quality,
        resolution: payload.resolution,
        fpsMode: payload.fpsMode,
        signal: controller.signal,
        createCanvas: (w, h) => new OffscreenCanvas(w, h),
        onProgress: (p) => {
          workerScope.postMessage({
            type: 'progress',
            runId: payload.runId,
            percent: p.percent,
            stage: p.stage,
            fps: p.fps,
            etaSeconds: p.etaSeconds,
          });
        },
      });

      workerScope.postMessage(
        {
          type: 'done',
          runId: payload.runId,
          buffer: result.buffer,
          audioIncluded: result.audioIncluded,
          encodedFrames: result.encodedFrames,
          avgFps: result.avgFps,
        },
        [result.buffer],
      );
    } catch (err: unknown) {
      const aborted =
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      const unsupportedCodec = err instanceof MediabunnyUnsupportedCodecError;
      const message =
        err instanceof Error
          ? err.message
          : 'Lỗi không xác định khi xuất video GPU.';

      workerScope.postMessage({
        type: 'error',
        runId: payload.runId,
        message,
        unsupportedCodec,
        aborted,
      });
    } finally {
      if (logoBitmap) {
        try {
          logoBitmap.close();
        } catch {
          // Ignore bitmap close error
        }
      }
      if (activeRunId === payload.runId) {
        activeRunId = null;
        activeAbortController = null;
      }
    }
  })();
});
