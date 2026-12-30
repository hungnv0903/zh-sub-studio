import type {
  BlurBoxConfig,
  DubbingConfig,
  SubtitleStyle,
} from './subtitle-style';
import type { SubtitleCue } from './types';

export type ExportResolutionPreset = 'original' | '720p';
export type ExportFpsMode = 'auto30' | 'source';

export interface BlurScratchGeometry {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  scratchW: number;
  scratchH: number;
  blurPx: number;
  innerX: number;
  innerY: number;
  innerW: number;
  innerH: number;
  dstX: number;
  dstY: number;
  dstW: number;
  dstH: number;
}

export interface AudioPipelineDecision {
  mode: 'none' | 'mediabunny-passthrough' | 'mediabunny-encode' | 'ffmpeg-fallback';
  needsOriginalVideoInFfmpeg: boolean;
}

function makeEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

/**
 * O(1) amortized monotonic subtitle cue lookup for sequential frame rendering.
 * Skips disabled cues and safely resets on backward seeks.
 */
export function createCueCursor(cues: SubtitleCue[]): {
  getActiveCue(currentMs: number): SubtitleCue | undefined;
} {
  const activeCues = cues
    .filter((cue) => !cue.disabled)
    .slice()
    .sort((a, b) => a.startMs - b.startMs);

  let index = 0;
  let lastMs = -Infinity;

  return {
    getActiveCue(currentMs: number): SubtitleCue | undefined {
      if (activeCues.length === 0) return undefined;
      if (currentMs < lastMs) {
        index = 0;
      }
      lastMs = currentMs;

      while (index < activeCues.length && activeCues[index]!.endMs < currentMs) {
        index++;
      }

      const candidate = activeCues[index];
      if (
        candidate &&
        currentMs >= candidate.startMs &&
        currentMs <= candidate.endMs
      ) {
        return candidate;
      }
      return undefined;
    },
  };
}

/**
 * Deterministic cache key for the rendered subtitle bitmap layer.
 * Returns `null` when no subtitle should be painted on this frame.
 */
export function computeSubtitleCacheKey(
  cue: SubtitleCue | undefined,
  style: SubtitleStyle,
  currentMs: number,
): string | null {
  if (!cue || cue.disabled) return null;
  const text = (cue.vi?.trim() || cue.zh).trim();
  if (!text) return null;

  const anim = style.animation ?? 'none';
  if (anim === 'none') {
    return `static:${cue.id}:${text}`;
  }

  const progress = Math.min(
    1,
    Math.max(0, (currentMs - cue.startMs) / Math.max(1, cue.endMs - cue.startMs)),
  );

  if (anim === 'fade') {
    if (progress >= 0.16 && progress <= 0.86) {
      return `fade:${cue.id}:steady:${text}`;
    }
    const bucket = Math.round(progress * 50);
    return `fade:${cue.id}:${bucket}:${text}`;
  }

  if (anim === 'pop') {
    if (progress >= 0.22) {
      return `pop:${cue.id}:steady:${text}`;
    }
    const bucket = Math.round(progress * 50);
    return `pop:${cue.id}:${bucket}:${text}`;
  }

  // Karaoke: only re-render when the spoken word boundary changes
  const plainLines = text.replace(/\*([^*]+)\*/g, '$1').split('\n');
  const wordStates = plainLines
    .map((line) => {
      const words = line.split(/\s+/).filter((w) => w.length > 0).length;
      return Math.ceil(progress * Math.max(1, words));
    })
    .join(',');
  return `karaoke:${cue.id}:${wordStates}:${text}`;
}

/**
 * Computes a padded, clamped source crop + downscaled scratch canvas geometry
 * so Cover Box Gaussian blur runs on ~1/16th as many pixels without dark edge bleeding.
 */
export function resolveBlurScratchRect(
  box: Pick<BlurBoxConfig, 'x' | 'y' | 'width' | 'height' | 'blurStrength'>,
  canvasW: number,
  canvasH: number,
  scaleDivisor: number = 4,
): BlurScratchGeometry | null {
  if (canvasW <= 0 || canvasH <= 0) return null;

  const dstX = Math.max(0, Math.min(canvasW, box.x * canvasW));
  const dstY = Math.max(0, Math.min(canvasH, box.y * canvasH));
  const dstW = Math.max(0, Math.min(canvasW - dstX, box.width * canvasW));
  const dstH = Math.max(0, Math.min(canvasH - dstY, box.height * canvasH));
  if (dstW < 2 || dstH < 2) return null;

  const div = Math.max(1, scaleDivisor);
  const pad = Math.ceil(Math.max(0, box.blurStrength) * 1.5);
  const srcX = Math.max(0, Math.floor(dstX - pad));
  const srcY = Math.max(0, Math.floor(dstY - pad));
  const srcRight = Math.min(canvasW, Math.ceil(dstX + dstW + pad));
  const srcBottom = Math.min(canvasH, Math.ceil(dstY + dstH + pad));
  const srcW = Math.max(2, srcRight - srcX);
  const srcH = Math.max(2, srcBottom - srcY);

  const scratchW = Math.max(2, Math.round(srcW / div));
  const scratchH = Math.max(2, Math.round(srcH / div));
  const scaleX = scratchW / srcW;
  const scaleY = scratchH / srcH;

  return {
    srcX,
    srcY,
    srcW,
    srcH,
    scratchW,
    scratchH,
    blurPx: Math.max(0.5, box.blurStrength / div),
    innerX: (dstX - srcX) * scaleX,
    innerY: (dstY - srcY) * scaleY,
    innerW: dstW * scaleX,
    innerH: dstH * scaleY,
    dstX,
    dstY,
    dstW,
    dstH,
  };
}

/**
 * Preserves native <= maxFps streams (23.976 / 24 / 25 / 30fps) 1:1 while
 * cleanly decimating higher frame-rate inputs (e.g. 60fps -> 30fps) without A/V drift.
 */
export function createFpsDecimator(maxFps: number | null): {
  evaluate(
    timestampSec: number,
    durationSec: number,
  ): { keep: boolean; timestampSec: number; durationSec: number };
} {
  let lastKeptTimestamp: number | null = null;

  return {
    evaluate(timestampSec: number, durationSec: number) {
      const safeDur =
        Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1 / 30;

      if (maxFps === null || !Number.isFinite(maxFps) || maxFps <= 0) {
        lastKeptTimestamp = timestampSec;
        return { keep: true, timestampSec, durationSec: safeDur };
      }

      const minInterval = 1 / maxFps;
      const threshold = minInterval * 0.9;

      if (lastKeptTimestamp === null) {
        lastKeptTimestamp = timestampSec;
        return {
          keep: true,
          timestampSec,
          durationSec: safeDur < threshold ? minInterval : safeDur,
        };
      }

      const gap = timestampSec - lastKeptTimestamp;
      if (gap < threshold) {
        return { keep: false, timestampSec, durationSec: safeDur };
      }

      lastKeptTimestamp = timestampSec;
      return {
        keep: true,
        timestampSec,
        durationSec: safeDur < threshold ? Math.max(minInterval, gap) : safeDur,
      };
    },
  };
}

/**
 * Optionally downscales >720p outputs to crisp even-aligned 720p for faster export,
 * without ever upscaling smaller source videos.
 */
export function resolveExportDimensions(
  baseDims: { width: number; height: number },
  resolution: ExportResolutionPreset,
): { width: number; height: number } {
  const safeW = makeEven(Math.max(320, baseDims.width));
  const safeH = makeEven(Math.max(240, baseDims.height));

  if (resolution !== '720p') {
    return { width: safeW, height: safeH };
  }

  const shortSide = Math.min(safeW, safeH);
  if (shortSide <= 720) {
    return { width: safeW, height: safeH };
  }

  const ratio = 720 / shortSide;
  return {
    width: makeEven(safeW * ratio),
    height: makeEven(safeH * ratio),
  };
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

/**
 * Routes Hybrid export audio through the fastest zero-WASM single-pass path
 * whenever supported, and ensures FFmpeg fallback never copies unused original video bytes.
 */
export function chooseAudioPipelineMode(input: {
  muted: boolean;
  volume: number;
  includeDubbing: boolean;
  dubbingAudioMode?: DubbingConfig['audioMode'];
  sourceHasAudio: boolean;
  sourceAudioCodec: string | null;
  canEncodeAac: boolean;
}): AudioPipelineDecision {
  const {
    muted,
    volume,
    includeDubbing,
    dubbingAudioMode,
    sourceHasAudio,
    sourceAudioCodec,
    canEncodeAac,
  } = input;

  if (!includeDubbing && (muted || !sourceHasAudio)) {
    return { mode: 'none', needsOriginalVideoInFfmpeg: false };
  }

  const isUnitVolume = Math.abs(volume - 1) <= 0.01;
  if (
    !includeDubbing &&
    !muted &&
    isUnitVolume &&
    sourceHasAudio &&
    sourceAudioCodec === 'aac'
  ) {
    return { mode: 'mediabunny-passthrough', needsOriginalVideoInFfmpeg: false };
  }

  if (canEncodeAac) {
    return { mode: 'mediabunny-encode', needsOriginalVideoInFfmpeg: false };
  }

  const needsOriginalVideoInFfmpeg = !(
    includeDubbing && (muted || dubbingAudioMode === 'replace')
  );
  return { mode: 'ffmpeg-fallback', needsOriginalVideoInFfmpeg };
}
