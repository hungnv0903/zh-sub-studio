import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { createCanvasFrameCompositor } from './canvas-frame-compositor';
import {
  resolveExportDimensions,
  resolveTargetBitrate,
  type ExportFpsMode,
  type ExportResolutionPreset,
} from './export-render-helpers';
import type {
  HybridWorkerRequest,
  HybridWorkerResponse,
} from './hybrid-export.worker';
import {
  estimateExportTelemetry,
  MediabunnyUnsupportedCodecError,
  type FastExportProgress,
} from './mediabunny-exporter';
import {
  resolveOutputDimensions,
  type BlurBoxConfig,
  type DubbingConfig,
  type FfmpegDuckedInterval,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';
import type { SubtitleCue } from './types';

export { resolveTargetBitrate };

export interface FastHybridExportResult {
  blob: Blob;
  audioIncluded: boolean;
  avgFps?: number;
}

export interface FastHybridExportParams {
  videoFile: File;
  logoFile?: File | null;
  dubbingBlob?: Blob | null;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  quality?: 'high' | 'balanced';
  resolution?: ExportResolutionPreset;
  fpsMode?: ExportFpsMode;
  signal?: AbortSignal;
  onProgress?: (progress: FastExportProgress) => void;
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.VideoEncoder !== 'undefined' &&
    typeof window.VideoFrame !== 'undefined'
  );
}

export function isFastWorkerHybridSupported(): boolean {
  return (
    isWebCodecsSupported() &&
    typeof window.VideoDecoder !== 'undefined' &&
    typeof window.Worker !== 'undefined' &&
    typeof window.OffscreenCanvas !== 'undefined'
  );
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Đã hủy xuất video.', 'AbortError');
  }
}

/**
 * Executes the fast Mediabunny GPU decode/encode path first and automatically
 * falls back to the optimized HTMLVideoElement WebCodecs path only when the
 * source container/codec is unsupported by WebCodecs VideoDecoder.
 */
export async function runWithHybridFallback<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await primary();
  } catch (err: unknown) {
    if (isAbortError(err) || signal?.aborted) {
      throw err;
    }
    if (err instanceof MediabunnyUnsupportedCodecError) {
      return await fallback();
    }
    throw err;
  }
}

// Reusable warm module Worker so consecutive short-video exports avoid Worker boot latency
let warmExportWorker: Worker | null = null;
let workerRunSeq = 0;

export function terminateWarmExportWorker(): void {
  if (warmExportWorker) {
    try {
      warmExportWorker.terminate();
    } catch {
      // Ignore worker terminate error
    }
    warmExportWorker = null;
  }
}

function getOrCreateWarmWorker(): Worker {
  if (!warmExportWorker) {
    warmExportWorker = new Worker(
      new URL('./hybrid-export.worker.ts', import.meta.url),
      { type: 'module' },
    );
  }
  return warmExportWorker;
}

async function runInHybridWorker(
  params: FastHybridExportParams,
): Promise<FastHybridExportResult> {
  throwIfAborted(params.signal);

  const worker = getOrCreateWarmWorker();
  workerRunSeq += 1;
  const runId = workerRunSeq;

  return new Promise<FastHybridExportResult>((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onWorkerError);
      params.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      try {
        const cancelMsg: HybridWorkerRequest = { type: 'cancel', runId };
        worker.postMessage(cancelMsg);
      } catch {
        // Ignore postMessage failure during cancel
      }
      // Terminate immediately to release GPU decoder/encoder VRAM & RAM on long videos
      terminateWarmExportWorker();
      reject(new DOMException('Đã hủy xuất video.', 'AbortError'));
    };

    const onWorkerError = (event: ErrorEvent) => {
      cleanup();
      terminateWarmExportWorker();
      reject(
        new MediabunnyUnsupportedCodecError(
          event.message || 'Web Worker xuất video gặp lỗi khởi tạo.',
        ),
      );
    };

    const onMessage = (event: MessageEvent<HybridWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.runId !== runId) return;

      if (msg.type === 'progress') {
        params.onProgress?.({
          percent: msg.percent,
          stage: msg.stage,
          fps: msg.fps,
          etaSeconds: msg.etaSeconds,
        });
        return;
      }

      if (msg.type === 'done') {
        cleanup();
        resolve({
          blob: new Blob([msg.buffer], { type: 'video/mp4' }),
          audioIncluded: msg.audioIncluded,
          avgFps: msg.avgFps,
        });
        return;
      }

      if (msg.type === 'error') {
        cleanup();
        if (msg.aborted) {
          terminateWarmExportWorker();
          reject(new DOMException('Đã hủy xuất video.', 'AbortError'));
          return;
        }
        if (msg.unsupportedCodec) {
          reject(new MediabunnyUnsupportedCodecError(msg.message));
          return;
        }
        reject(new Error(msg.message));
      }
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onWorkerError);
    params.signal?.addEventListener('abort', onAbort, { once: true });

    const fontUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/fonts/BeVietnamPro-Bold.ttf`
        : undefined;

    const startMsg: HybridWorkerRequest = {
      type: 'start',
      payload: {
        runId,
        videoFile: params.videoFile,
        logoFile: params.logoFile ?? null,
        dubbingBlob: params.dubbingBlob ?? null,
        dubbingConfig: params.dubbingConfig,
        duckedIntervals: params.duckedIntervals,
        cues: params.cues,
        style: params.style,
        blurBox: params.blurBox,
        videoEdit: params.videoEdit,
        overlay: params.overlay,
        quality: params.quality ?? 'high',
        resolution: params.resolution ?? 'original',
        fpsMode: params.fpsMode ?? 'auto30',
        fontUrl,
      },
    };
    worker.postMessage(startMsg);
  });
}

/**
 * Primary fast Hybrid exporter for all video lengths (short & long):
 * Runs sequential GPU VideoDecoder + OffscreenCanvas + GPU VideoEncoder + single-pass
 * audio inside a warm Web Worker, falling back automatically to the optimized
 * HTMLVideoElement WebCodecs exporter if the input codec/container isn't supported.
 */
export async function exportVideoFastHybrid(
  params: FastHybridExportParams,
): Promise<FastHybridExportResult> {
  if (!isWebCodecsSupported()) {
    throw new Error(
      'Trình duyệt hiện tại không hỗ trợ WebCodecs VideoEncoder. Hãy dùng chế độ ffmpeg.wasm.',
    );
  }

  const runFallback = async (): Promise<FastHybridExportResult> => {
    const blob = await exportVideoWithWebCodecs({
      videoFile: params.videoFile,
      logoFile: params.logoFile,
      cues: params.cues,
      style: params.style,
      blurBox: params.blurBox,
      videoEdit: params.videoEdit,
      overlay: params.overlay,
      quality: params.quality,
      resolution: params.resolution,
      signal: params.signal,
      onProgress: (percent, stage, fps, etaSeconds) => {
        params.onProgress?.({ percent, stage, fps, etaSeconds });
      },
    });
    return { blob, audioIncluded: false };
  };

  if (!isFastWorkerHybridSupported()) {
    return runFallback();
  }

  return runWithHybridFallback(
    () => runInHybridWorker(params),
    runFallback,
    params.signal,
  );
}

async function seekVideo(
  video: HTMLVideoElement,
  timeSec: number,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  if (Math.abs(video.currentTime - timeSec) < 0.001) {
    return;
  }
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Không thể seek khung hình video.'));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Đã hủy xuất video.', 'AbortError'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = timeSec;
  });
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Không tải được ảnh Logo.'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Fallback WebCodecs exporter using `<video>` seeking + shared CanvasFrameCompositor
 * (cropped blur + cached subtitles + hardwareAcceleration + encodeQueueSize backpressure).
 */
export async function exportVideoWithWebCodecs(params: {
  videoFile: File;
  logoFile?: File | null;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  fps?: number;
  quality?: 'high' | 'balanced';
  resolution?: ExportResolutionPreset;
  signal?: AbortSignal;
  onProgress?: (
    percent: number,
    stage: string,
    fps?: number,
    etaSeconds?: number,
  ) => void;
}): Promise<Blob> {
  if (!isWebCodecsSupported()) {
    throw new Error(
      'Trình duyệt hiện tại không hỗ trợ WebCodecs VideoEncoder. Hãy dùng chế độ ffmpeg.wasm.',
    );
  }

  throwIfAborted(params.signal);

  const fps = params.fps ?? 30;
  const videoUrl = URL.createObjectURL(params.videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = videoUrl;

  const logoImg = params.logoFile ? await loadImage(params.logoFile) : null;
  let encoder: VideoEncoder | null = null;

  try {
    throwIfAborted(params.signal);
    params.onProgress?.(5, 'Đang đọc metadata video (chế độ tương thích)...');
    await new Promise<void>((resolve, reject) => {
      const onMeta = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Không đọc được metadata video.'));
      };
      const onAbort = () => {
        cleanup();
        reject(new DOMException('Đã hủy xuất video.', 'AbortError'));
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('error', onErr);
        params.signal?.removeEventListener('abort', onAbort);
      };
      video.addEventListener('loadedmetadata', onMeta, { once: true });
      video.addEventListener('error', onErr, { once: true });
      params.signal?.addEventListener('abort', onAbort, { once: true });
    });

    const baseDims = resolveOutputDimensions(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      params.videoEdit.aspectRatio,
    );
    const outDims = resolveExportDimensions(
      baseDims,
      params.resolution ?? 'original',
    );
    const width = outDims.width % 2 === 0 ? outDims.width : outDims.width + 1;
    const height =
      outDims.height % 2 === 0 ? outDims.height : outDims.height + 1;

    const startSec = Math.max(0, params.videoEdit.trimStartMs / 1000);
    const endSec = Math.min(
      video.duration || 0,
      params.videoEdit.trimEndMs !== null &&
        params.videoEdit.trimEndMs > params.videoEdit.trimStartMs
        ? params.videoEdit.trimEndMs / 1000
        : video.duration || 0,
    );
    const durationSec = Math.max(0.2, endSec - startSec);
    const totalFrames = Math.max(1, Math.floor(durationSec * fps));

    const compositor = createCanvasFrameCompositor({
      width,
      height,
      srcWidth: video.videoWidth || width,
      srcHeight: video.videoHeight || height,
      cues: params.cues,
      style: params.style,
      blurBox: params.blurBox,
      videoEdit: params.videoEdit,
      overlay: params.overlay,
      logoImage: logoImg,
      startSec,
      endSec,
      createCanvas: (w, h) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
      },
    });

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
      },
      fastStart: 'in-memory',
    });

    const frameDurationUs = Math.round(1_000_000 / fps);
    let encoderError: Error | null = null;
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        try {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          const safeDuration =
            typeof chunk.duration === 'number' &&
            Number.isFinite(chunk.duration) &&
            chunk.duration >= 0
              ? chunk.duration
              : frameDurationUs;
          const safeTimestamp =
            typeof chunk.timestamp === 'number' &&
            Number.isFinite(chunk.timestamp) &&
            chunk.timestamp >= 0
              ? chunk.timestamp
              : 0;

          if (meta?.decoderConfig) {
            muxer.addVideoChunkRaw(
              data,
              chunk.type,
              safeTimestamp,
              safeDuration,
              {
                ...meta,
                decoderConfig: {
                  ...meta.decoderConfig,
                  colorSpace: meta.decoderConfig.colorSpace ?? {
                    primaries: 'bt709',
                    transfer: 'bt709',
                    matrix: 'bt709',
                    fullRange: false,
                  },
                },
              },
            );
          } else {
            muxer.addVideoChunkRaw(
              data,
              chunk.type,
              safeTimestamp,
              safeDuration,
            );
          }
        } catch (err: unknown) {
          encoderError =
            err instanceof Error ? err : new Error('Muxer failed to add chunk.');
        }
      },
      error: (err) => {
        encoderError =
          err instanceof Error ? err : new Error('VideoEncoder error.');
      },
    });

    const targetBitrate = resolveTargetBitrate(
      width,
      height,
      fps,
      params.quality ?? 'high',
    );
    const candidateCodecs = [
      'avc1.640028',
      'avc1.4d0028',
      'avc1.420028',
      'avc1.42E01F',
    ];
    const hwPreferences: Array<HardwareAcceleration> = [
      'prefer-hardware',
      'no-preference',
    ];
    let chosenConfig: VideoEncoderConfig | null = null;
    for (const hardwareAcceleration of hwPreferences) {
      for (const codec of candidateCodecs) {
        const candidate: VideoEncoderConfig = {
          codec,
          width,
          height,
          bitrate: targetBitrate,
          framerate: fps,
          hardwareAcceleration,
        };
        try {
          const support = await VideoEncoder.isConfigSupported(candidate);
          if (support.supported) {
            chosenConfig = support.config ?? candidate;
            break;
          }
        } catch {
          // Try next profile
        }
      }
      if (chosenConfig) break;
    }

    if (!chosenConfig) {
      throw new Error(
        `Trình duyệt không hỗ trợ mã hóa H.264 cho độ phân giải ${width}×${height}. Hãy dùng chế độ ffmpeg.wasm.`,
      );
    }

    encoder.configure(chosenConfig);

    const startWallMs = performance.now();

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      throwIfAborted(params.signal);
      const currentSec = startSec + frameIdx / fps;
      await seekVideo(video, currentSec, params.signal);
      throwIfAborted(params.signal);

      compositor.renderFrame(
        (ctx, cx, cy, cw, ch, dx, dy, dw, dh) => {
          ctx.drawImage(video, cx, cy, cw, ch, dx, dy, dw, dh);
        },
        currentSec,
      );

      // Backpressure guard so long videos do not queue excessive VideoFrames in RAM
      while (encoder.encodeQueueSize > 6) {
        throwIfAborted(params.signal);
        await new Promise((r) => setTimeout(r, 4));
      }

      const videoFrame = new VideoFrame(compositor.canvas, {
        timestamp: Math.round((frameIdx * 1_000_000) / fps),
        duration: frameDurationUs,
      });
      encoder.encode(videoFrame, { keyFrame: frameIdx % (fps * 2) === 0 });
      videoFrame.close();

      if (encoderError) {
        throw encoderError;
      }

      if (frameIdx % 5 === 0 || frameIdx === totalFrames - 1) {
        const pct = Math.min(
          98,
          Math.round(((frameIdx + 1) / totalFrames) * 95) + 5,
        );
        const telemetry = estimateExportTelemetry({
          processedFrames: frameIdx + 1,
          elapsedMs: Math.max(1, performance.now() - startWallMs),
          currentRelSec: currentSec - startSec,
          durationSec,
        });
        params.onProgress?.(
          pct,
          `WebCodecs đang mã hóa (${frameIdx + 1}/${totalFrames} frame)...`,
          telemetry.fps,
          telemetry.etaSeconds,
        );
      }
    }

    throwIfAborted(params.signal);
    await encoder.flush();
    throwIfAborted(params.signal);
    if (encoderError) {
      throw encoderError;
    }
    encoder.close();
    encoder = null;
    muxer.finalize();

    params.onProgress?.(100, 'Hoàn tất xuất video tăng tốc phần cứng!');
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (encoder && encoder.state !== 'closed') {
      try {
        encoder.close();
      } catch {
        // Ignore close errors during abort cleanup
      }
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(videoUrl);
  }
}
