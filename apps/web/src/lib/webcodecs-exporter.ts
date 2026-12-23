import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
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

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Không thể seek khung hình video.'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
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
  onProgress?: (percent: number, stage: string) => void;
}): Promise<Blob> {
  if (!isWebCodecsSupported()) {
    throw new Error(
      'Trình duyệt hiện tại không hỗ trợ WebCodecs VideoEncoder. Hãy dùng chế độ ffmpeg.wasm.',
    );
  }

  const fps = params.fps ?? 30;
  const videoUrl = URL.createObjectURL(params.videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = videoUrl;

  const logoImg = params.logoFile ? await loadImage(params.logoFile) : null;

  try {
    params.onProgress?.(5, 'Đang đọc metadata video...');
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Không đọc được metadata video.'));
    });

    const outDims = resolveOutputDimensions(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      params.videoEdit.aspectRatio,
    );
    const width = outDims.width;
    const height = outDims.height;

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

    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        throw err;
      },
    });

    encoder.configure({
      codec: 'avc1.640028',
      width,
      height,
      bitrate: 3_500_000,
      framerate: fps,
    });

    const srcRatio = (video.videoWidth || width) / (video.videoHeight || height);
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

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      const currentSec = startSec + frameIdx / fps;
      const currentMs = currentSec * 1000;
      await seekVideo(video, currentSec);

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(video, drawX, drawY, drawW, drawH);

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
          ctx.filter = `blur(${params.blurBox.blurStrength}px)`;
          ctx.drawImage(video, drawX, drawY, drawW, drawH);
          ctx.filter = 'none';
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

      const videoFrame = new VideoFrame(canvas, {
        timestamp: Math.round((frameIdx * 1_000_000) / fps),
      });
      encoder.encode(videoFrame, { keyFrame: frameIdx % (fps * 2) === 0 });
      videoFrame.close();

      if (frameIdx % 5 === 0 || frameIdx === totalFrames - 1) {
        const pct = Math.min(98, Math.round(((frameIdx + 1) / totalFrames) * 95) + 5);
        params.onProgress?.(
          pct,
          `WebCodecs đang mã hóa (${frameIdx + 1}/${totalFrames} frame)...`,
        );
      }
    }

    await encoder.flush();
    encoder.close();
    muxer.finalize();

    params.onProgress?.(100, 'Hoàn tất xuất video tăng tốc phần cứng!');
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    URL.revokeObjectURL(videoUrl);
  }
}
