import {
  buildVideoCssFilter,
  drawSubtitleOnCanvas,
  hexToRgba,
  type BlurBoxConfig,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';
import {
  computeSubtitleCacheKey,
  createCueCursor,
  resolveBlurScratchRect,
} from './export-render-helpers';
import type { SubtitleCue } from './types';

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
export type AnyCanvasContext2D =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export type FrameDrawCallback = (
  ctx: AnyCanvasContext2D,
  cropX: number,
  cropY: number,
  cropW: number,
  cropH: number,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number,
) => void;

export interface CompositorStats {
  framesDrawn: number;
  subtitleRenders: number;
  subtitleCacheHits: number;
}

export interface CanvasFrameCompositorParams {
  width: number;
  height: number;
  srcWidth: number;
  srcHeight: number;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  logoImage: ImageBitmap | HTMLImageElement | null;
  startSec: number;
  endSec: number;
  createCanvas: (width: number, height: number) => AnyCanvas;
}

export interface CanvasFrameCompositor {
  canvas: AnyCanvas;
  renderFrame(drawSource: FrameDrawCallback, currentSec: number): void;
  getStats(): CompositorStats;
}

function get2dContext(
  canvas: AnyCanvas,
  options?: CanvasRenderingContext2DSettings,
): AnyCanvasContext2D {
  const ctx = canvas.getContext('2d', options) as AnyCanvasContext2D | null;
  if (!ctx) {
    throw new Error('Không khởi tạo được Canvas 2D context.');
  }
  return ctx;
}

/**
 * High-speed Canvas 2D frame compositor shared by both the Web Worker Mediabunny
 * pipeline (OffscreenCanvas) and the HTMLVideoElement fallback (HTMLCanvasElement).
 *
 * Optimizations:
 * - Pre-renders pinned header title ONCE onto a static scratch layer.
 * - Caches rendered subtitle bitmap via `computeSubtitleCacheKey` (skips 95%+ text redraws).
 * - Uses O(1) monotonic cue cursor instead of scanning all cues per frame.
 * - Runs Cover Box blur on a 1/4-scale cropped scratch canvas (~80x fewer blurred pixels)
 *   and blurred letterbox background on a 1/8-scale scratch canvas (~64x fewer pixels).
 */
export function createCanvasFrameCompositor(
  params: CanvasFrameCompositorParams,
): CanvasFrameCompositor {
  const {
    width,
    height,
    cues,
    style,
    blurBox,
    videoEdit,
    overlay,
    logoImage,
    startSec,
    endSec,
    createCanvas,
  } = params;

  const srcW = Math.max(2, params.srcWidth || width);
  const srcH = Math.max(2, params.srcHeight || height);
  const durationSec = Math.max(0.2, endSec - startSec);

  const canvas = createCanvas(width, height);
  const ctx = get2dContext(canvas, { alpha: false, desynchronized: true });

  const subCanvas = createCanvas(width, height);
  const subCtx = get2dContext(subCanvas);

  // Pre-render pinned header title ONCE so it is never re-measured/re-drawn per frame
  let titleCanvas: AnyCanvas | null = null;
  if (overlay.titleText.trim().length > 0) {
    titleCanvas = createCanvas(width, height);
    const titleCtx = get2dContext(titleCanvas);
    drawSubtitleOnCanvas(titleCtx, '', width, height, style, overlay, 0.5, {
      skipTitle: false,
    });
  }

  // Fit-inside rect for main video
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
  const hasLetterbox = drawX > 1 || drawY > 1;

  // Light Creator Video Polish parameters (100% Preview–Export parity)
  const videoZoom = Math.min(1.35, Math.max(1, videoEdit.zoom ?? 1));
  const flipH = Boolean(videoEdit.flipHorizontal);
  const colorFilter = buildVideoCssFilter(videoEdit);
  const useBlurredBg =
    videoEdit.backgroundMode === 'blur' &&
    videoEdit.aspectRatio !== 'original' &&
    hasLetterbox;
  const useFadeInOut = Boolean(videoEdit.fadeInOut);

  // Crop source rect inside original video when zoomed > 1.0
  const cropW = srcW / videoZoom;
  const cropH = srcH / videoZoom;
  const cropX = (srcW - cropW) / 2;
  const cropY = (srcH - cropH) / 2;

  // 1/8-scale scratch canvas for CapCut-style blurred video background fill
  let bgScratchCanvas: AnyCanvas | null = null;
  let bgScratchCtx: AnyCanvasContext2D | null = null;
  let bgCoverW = 0;
  let bgCoverH = 0;
  let bgCoverX = 0;
  let bgCoverY = 0;
  if (useBlurredBg) {
    const bgW = Math.max(16, Math.round(width / 8));
    const bgH = Math.max(16, Math.round(height / 8));
    bgScratchCanvas = createCanvas(bgW, bgH);
    bgScratchCtx = get2dContext(bgScratchCanvas, { alpha: false });
    if (srcRatio > dstRatio) {
      bgCoverH = bgH;
      bgCoverW = bgH * srcRatio;
      bgCoverX = (bgW - bgCoverW) / 2;
    } else {
      bgCoverW = bgW;
      bgCoverH = bgW / srcRatio;
      bgCoverY = (bgH - bgCoverH) / 2;
    }
  }

  // 1/4-scale cropped scratch canvas for Gaussian Blur Cover Box
  const blurGeom =
    blurBox.enabled && blurBox.mode === 'blur'
      ? resolveBlurScratchRect(blurBox, width, height, 4)
      : null;
  let blurScratchCanvas: AnyCanvas | null = null;
  let blurScratchCtx: AnyCanvasContext2D | null = null;
  if (blurGeom) {
    blurScratchCanvas = createCanvas(blurGeom.scratchW, blurGeom.scratchH);
    blurScratchCtx = get2dContext(blurScratchCanvas, { alpha: false });
  }

  // Precomputed Logo draw rect
  const logoRect = logoImage
    ? (() => {
        const lw = width * overlay.logoScale;
        const lh = lw * (logoImage.height / Math.max(1, logoImage.width));
        return {
          x: overlay.logoX * width - lw / 2,
          y: overlay.logoY * height - lh / 2,
          w: lw,
          h: lh,
        };
      })()
    : null;

  const cueCursor = createCueCursor(cues);
  let lastSubCacheKey: string | null = null;
  let framesDrawn = 0;
  let subtitleRenders = 0;
  let subtitleCacheHits = 0;

  const bgFilterStr = [
    colorFilter !== 'none' ? colorFilter : '',
    'blur(3px)',
    'brightness(0.75)',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    canvas,

    renderFrame(drawSource: FrameDrawCallback, currentSec: number): void {
      framesDrawn++;

      // 1. Background fill (letterbox black OR downscaled blurred video fill)
      if (useBlurredBg && bgScratchCanvas && bgScratchCtx) {
        bgScratchCtx.save();
        bgScratchCtx.filter = bgFilterStr;
        if (flipH) {
          bgScratchCtx.translate(bgScratchCanvas.width, 0);
          bgScratchCtx.scale(-1, 1);
        }
        drawSource(
          bgScratchCtx,
          cropX,
          cropY,
          cropW,
          cropH,
          bgCoverX,
          bgCoverY,
          bgCoverW,
          bgCoverH,
        );
        bgScratchCtx.restore();

        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(bgScratchCanvas, 0, 0, width, height);
      } else if (hasLetterbox) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
      }

      // 2. Main video frame (with flip, zoom & color filter)
      ctx.save();
      if (colorFilter !== 'none') {
        ctx.filter = colorFilter;
      }
      if (flipH) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      drawSource(ctx, cropX, cropY, cropW, cropH, drawX, drawY, drawW, drawH);
      ctx.restore();

      // 3. Cover Box (Solid OR 1/4-scale cropped Gaussian Blur)
      if (blurBox.enabled) {
        if (blurBox.mode === 'solid') {
          const bx = blurBox.x * width;
          const by = blurBox.y * height;
          const bw = blurBox.width * width;
          const bh = blurBox.height * height;
          ctx.fillStyle = hexToRgba(blurBox.solidColor, blurBox.solidOpacity);
          ctx.fillRect(bx, by, bw, bh);
        } else if (blurGeom && blurScratchCanvas && blurScratchCtx) {
          blurScratchCtx.save();
          blurScratchCtx.filter = `blur(${blurGeom.blurPx.toFixed(2)}px)`;
          blurScratchCtx.drawImage(
            canvas,
            blurGeom.srcX,
            blurGeom.srcY,
            blurGeom.srcW,
            blurGeom.srcH,
            0,
            0,
            blurGeom.scratchW,
            blurGeom.scratchH,
          );
          blurScratchCtx.restore();

          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(
            blurScratchCanvas,
            blurGeom.innerX,
            blurGeom.innerY,
            blurGeom.innerW,
            blurGeom.innerH,
            blurGeom.dstX,
            blurGeom.dstY,
            blurGeom.dstW,
            blurGeom.dstH,
          );
          ctx.restore();
        }
      }

      // 4. Optional Logo Watermark
      if (logoImage && logoRect) {
        ctx.save();
        ctx.globalAlpha = overlay.logoOpacity;
        ctx.drawImage(
          logoImage,
          logoRect.x,
          logoRect.y,
          logoRect.w,
          logoRect.h,
        );
        ctx.restore();
      }

      // 5. Optional Pre-Rendered Pinned Title
      if (titleCanvas) {
        ctx.drawImage(titleCanvas, 0, 0);
      }

      // 6. Cached Subtitle Layer (re-rendered only when cue or animation bucket changes)
      const currentMs = currentSec * 1000;
      const activeCue = cueCursor.getActiveCue(currentMs);
      const cacheKey = computeSubtitleCacheKey(activeCue, style, currentMs);
      if (cacheKey !== null && activeCue) {
        if (cacheKey !== lastSubCacheKey) {
          const text = activeCue.vi?.trim() || activeCue.zh;
          const progress = Math.min(
            1,
            Math.max(
              0,
              (currentMs - activeCue.startMs) /
                Math.max(1, activeCue.endMs - activeCue.startMs),
            ),
          );
          drawSubtitleOnCanvas(
            subCtx,
            text,
            width,
            height,
            style,
            overlay,
            progress,
            { skipTitle: true },
          );
          lastSubCacheKey = cacheKey;
          subtitleRenders++;
        } else {
          subtitleCacheHits++;
        }
        ctx.drawImage(subCanvas, 0, 0);
      } else {
        lastSubCacheKey = null;
      }

      // 7. Optional 0.5s Fade-in / Fade-out overlay
      if (useFadeInOut && durationSec > 0.6) {
        const elapsedSec = currentSec - startSec;
        const remainSec = endSec - currentSec;
        const fadeFactor = Math.min(1, elapsedSec / 0.5, remainSec / 0.5);
        if (fadeFactor < 0.999) {
          ctx.fillStyle = `rgba(0,0,0,${(1 - Math.max(0, fadeFactor)).toFixed(3)})`;
          ctx.fillRect(0, 0, width, height);
        }
      }
    },

    getStats(): CompositorStats {
      return { framesDrawn, subtitleRenders, subtitleCacheHits };
    },
  };
}
