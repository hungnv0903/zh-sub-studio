import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  buildVideoCssFilter,
  drawSubtitleOnCanvas,
  hexToRgba,
  resolveOutputDimensions,
  type BlurBoxConfig,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';
import { findActiveCue } from './subtitle-time';
import type { SubtitleCue } from './types';

export function isWebCodecsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.VideoEncoder !== 'undefined' &&
    typeof window.VideoFrame !== 'undefined'
  );
}

export function resolveTargetBitrate(
  width: number,
  height: number,
  fps: number = 30,
  quality: 'high' | 'balanced' = 'high',
): number {
  const pixels = width * height;
  let baseBitrate = 3_500_000;
  if (pixels >= 1_800_000) {
    baseBitrate = 9_000_000; // 1080p / 1080x1920 crisp creator quality
  } else if (pixels >= 850_000) {
    baseBitrate = 5_500_000; // 720p / 720x1280
  }
  const fpsFactor = fps > 30 ? Math.min(1.5, fps / 30) : 1;
  const qualityFactor = quality === 'balanced' ? 0.72 : 1;
  return Math.min(16_000_000, Math.round(baseBitrate * fpsFactor * qualityFactor));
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
  signal?: AbortSignal;
  onProgress?: (percent: number, stage: string) => void;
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
    params.onProgress?.(5, 'Đang đọc metadata video...');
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

    const outDims = resolveOutputDimensions(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      params.videoEdit.aspectRatio,
    );
    const width = outDims.width % 2 === 0 ? outDims.width : outDims.width + 1;
    const height = outDims.height % 2 === 0 ? outDims.height : outDims.height + 1;

    const startSec = Math.max(0, params.videoEdit.trimStartMs / 1000);
    const endSec = Math.min(
      video.duration || 0,
      params.videoEdit.trimEndMs !== null && params.videoEdit.trimEndMs > params.videoEdit.trimStartMs
        ? params.videoEdit.trimEndMs / 1000
        : video.duration || 0,
    );
    const durationSec = Math.max(0.2, endSec - startSec);
    const totalFrames = Math.max(1, Math.floor(durationSec * fps));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

    const subCanvas = document.createElement('canvas');
    subCanvas.width = width;
    subCanvas.height = height;
    const subCtx = subCanvas.getContext('2d');
    if (!subCtx) throw new Error('Không khởi tạo được Subtitle Canvas 2D.');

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
            muxer.addVideoChunkRaw(data, chunk.type, safeTimestamp, safeDuration);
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
    let chosenConfig: VideoEncoderConfig | null = null;
    for (const codec of candidateCodecs) {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate: targetBitrate,
        framerate: fps,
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

    if (!chosenConfig) {
      throw new Error(
        `Trình duyệt không hỗ trợ mã hóa H.264 cho độ phân giải ${width}×${height}. Hãy dùng chế độ ffmpeg.wasm.`,
      );
    }

    encoder.configure(chosenConfig);

    const srcW = video.videoWidth || width;
    const srcH = video.videoHeight || height;
    const srcRatio = srcW / srcH;
    const dstRatio = width / height;
    let drawW = width;
    let drawH = height;
    let drawX = 0;
    let drawY = 0;
    if (srcRatio > dstRatio) {
      drawW = width;
      drawH = width / srcRatio;
      drawY = (height - drawH) / 2;
    } else {
      drawH = height;
      drawW = height * srcRatio;
      drawX = (width - drawW) / 2;
    }

    // Light Creator Video Polish parameters (100% Preview–Export parity)
    const videoZoom = Math.min(1.35, Math.max(1, params.videoEdit.zoom ?? 1));
    const flipH = Boolean(params.videoEdit.flipHorizontal);
    const colorFilter = buildVideoCssFilter(params.videoEdit);
    const useBlurredBg =
      params.videoEdit.backgroundMode === 'blur' &&
      params.videoEdit.aspectRatio !== 'original' &&
      (drawX > 1 || drawY > 1);
    const useFadeInOut = Boolean(params.videoEdit.fadeInOut);

    // Cover rect for blurred background fill
    let coverW = width;
    let coverH = height;
    let coverX = 0;
    let coverY = 0;
    if (srcRatio > dstRatio) {
      coverH = height;
      coverW = height * srcRatio;
      coverX = (width - coverW) / 2;
    } else {
      coverW = width;
      coverH = width / srcRatio;
      coverY = (height - coverH) / 2;
    }

    // Crop source rect inside original video when zoomed > 1.0
    const cropW = srcW / videoZoom;
    const cropH = srcH / videoZoom;
    const cropX = (srcW - cropW) / 2;
    const cropY = (srcH - cropH) / 2;

    const drawPolishedVideo = (extraFilter?: string) => {
      const combinedFilter = [
        colorFilter !== 'none' ? colorFilter : '',
        extraFilter ?? '',
      ]
        .filter(Boolean)
        .join(' ');

      ctx.save();
      if (combinedFilter) {
        ctx.filter = combinedFilter;
      }
      if (flipH) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, cropX, cropY, cropW, cropH, drawX, drawY, drawW, drawH);
      ctx.restore();
    };

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      throwIfAborted(params.signal);
      const currentSec = startSec + frameIdx / fps;
      const currentMs = currentSec * 1000;
      await seekVideo(video, currentSec, params.signal);
      throwIfAborted(params.signal);

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      // Optional CapCut-style blurred video background fill (replaces black letterbox bars)
      if (useBlurredBg) {
        const bgFilter = [
          colorFilter !== 'none' ? colorFilter : '',
          'blur(24px)',
          'brightness(0.75)',
        ]
          .filter(Boolean)
          .join(' ');
        ctx.save();
        ctx.filter = bgFilter;
        if (flipH) {
          ctx.translate(width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(video, cropX, cropY, cropW, cropH, coverX, coverY, coverW, coverH);
        ctx.restore();
      }

      // Main video frame (with flip, zoom & color filter)
      drawPolishedVideo();

      // Cover Box (Blur or Solid)
      if (params.blurBox.enabled) {
        const bx = params.blurBox.x * width;
        const by = params.blurBox.y * height;
        const bw = params.blurBox.width * width;
        const bh = params.blurBox.height * height;

        if (params.blurBox.mode === 'solid') {
          ctx.fillStyle = hexToRgba(
            params.blurBox.solidColor,
            params.blurBox.solidOpacity,
          );
          ctx.fillRect(bx, by, bw, bh);
        } else {
          ctx.save();
          ctx.beginPath();
          ctx.rect(bx, by, bw, bh);
          ctx.clip();
          drawPolishedVideo(`blur(${params.blurBox.blurStrength}px)`);
          ctx.restore();
        }
      }

      // Optional Logo Watermark
      if (logoImg) {
        const lw = width * params.overlay.logoScale;
        const lh = lw * (logoImg.height / Math.max(1, logoImg.width));
        const lx = params.overlay.logoX * width - lw / 2;
        const ly = params.overlay.logoY * height - lh / 2;
        ctx.save();
        ctx.globalAlpha = params.overlay.logoOpacity;
        ctx.drawImage(logoImg, lx, ly, lw, lh);
        ctx.restore();
      }

      // Subtitle + Title using exact shared Canvas renderer
      const activeCue = findActiveCue(params.cues, currentMs);
      const text = activeCue ? activeCue.vi?.trim() || activeCue.zh : '';
      const progress = activeCue
        ? Math.min(
            1,
            Math.max(
              0,
              (currentMs - activeCue.startMs) /
                Math.max(1, activeCue.endMs - activeCue.startMs),
            ),
          )
        : 0.5;
      drawSubtitleOnCanvas(
        subCtx,
        text,
        width,
        height,
        params.style,
        params.overlay,
        progress,
      );
      ctx.drawImage(subCanvas, 0, 0);

      // Optional 0.5s Fade-in / Fade-out overlay
      if (useFadeInOut && durationSec > 0.6) {
        const elapsedSec = currentSec - startSec;
        const remainSec = endSec - currentSec;
        const fadeFactor = Math.min(1, elapsedSec / 0.5, remainSec / 0.5);
        if (fadeFactor < 0.999) {
          ctx.fillStyle = `rgba(0,0,0,${(1 - Math.max(0, fadeFactor)).toFixed(3)})`;
          ctx.fillRect(0, 0, width, height);
        }
      }

      const videoFrame = new VideoFrame(canvas, {
        timestamp: Math.round((frameIdx * 1_000_000) / fps),
        duration: frameDurationUs,
      });
      encoder.encode(videoFrame, { keyFrame: frameIdx % (fps * 2) === 0 });
      videoFrame.close();

      if (encoderError) {
        throw encoderError;
      }

      if (frameIdx % 5 === 0 || frameIdx === totalFrames - 1) {
        const pct = Math.min(98, Math.round(((frameIdx + 1) / totalFrames) * 95) + 5);
        params.onProgress?.(
          pct,
          `WebCodecs đang mã hóa (${frameIdx + 1}/${totalFrames} frame)...`,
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
