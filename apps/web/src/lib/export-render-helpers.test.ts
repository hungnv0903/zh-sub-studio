import { describe, expect, it } from 'vitest';
import {
  chooseAudioPipelineMode,
  computeSubtitleCacheKey,
  createCueCursor,
  createFpsDecimator,
  resolveBlurScratchRect,
  resolveExportDimensions,
} from './export-render-helpers';
import { DEFAULT_SUBTITLE_STYLE } from './subtitle-style';
import type { SubtitleCue } from './types';

const sampleCues: SubtitleCue[] = [
  {
    id: 1,
    startTime: '00:00:01,000',
    endTime: '00:00:03,000',
    startMs: 1000,
    endMs: 3000,
    zh: '你好',
    vi: 'Xin chào',
  },
  {
    id: 2,
    startTime: '00:00:03,500',
    endTime: '00:00:05,000',
    startMs: 3500,
    endMs: 5000,
    zh: '隐藏',
    vi: 'Ẩn',
    disabled: true,
  },
  {
    id: 3,
    startTime: '00:00:06,000',
    endTime: '00:00:09,000',
    startMs: 6000,
    endMs: 9000,
    zh: '世界',
    vi: 'Thế giới rất rộng lớn',
  },
];

describe('createCueCursor', () => {
  it('advances monotonically in O(1), skips disabled cues, and handles backward seeks', () => {
    const cursor = createCueCursor(sampleCues);
    expect(cursor.getActiveCue(500)).toBeUndefined();
    expect(cursor.getActiveCue(1500)?.id).toBe(1);
    expect(cursor.getActiveCue(4000)).toBeUndefined();
    expect(cursor.getActiveCue(7000)?.id).toBe(3);
    expect(cursor.getActiveCue(2000)?.id).toBe(1);
  });
});

describe('computeSubtitleCacheKey', () => {
  it('returns null when no active cue and a stable key across frames for animation=none', () => {
    expect(
      computeSubtitleCacheKey(undefined, DEFAULT_SUBTITLE_STYLE, 500),
    ).toBeNull();
    const k1 = computeSubtitleCacheKey(
      sampleCues[0],
      { ...DEFAULT_SUBTITLE_STYLE, animation: 'none' },
      1100,
    );
    const k2 = computeSubtitleCacheKey(
      sampleCues[0],
      { ...DEFAULT_SUBTITLE_STYLE, animation: 'none' },
      2900,
    );
    expect(k1).toBeTruthy();
    expect(k1).toBe(k2);
  });

  it('caches steady-state middle of fade/pop and keys karaoke by spoken word count', () => {
    const fadeStyle = { ...DEFAULT_SUBTITLE_STYLE, animation: 'fade' as const };
    const mid1 = computeSubtitleCacheKey(sampleCues[0], fadeStyle, 1800); // progress 0.40
    const mid2 = computeSubtitleCacheKey(sampleCues[0], fadeStyle, 2200); // progress 0.60
    const entry = computeSubtitleCacheKey(sampleCues[0], fadeStyle, 1080); // progress 0.04
    expect(mid1).toBe(mid2);
    expect(entry).not.toBe(mid1);

    const karaokeStyle = {
      ...DEFAULT_SUBTITLE_STYLE,
      animation: 'karaoke' as const,
    };
    const w1 = computeSubtitleCacheKey(sampleCues[2], karaokeStyle, 6100);
    const w1Same = computeSubtitleCacheKey(sampleCues[2], karaokeStyle, 6200);
    const wLast = computeSubtitleCacheKey(sampleCues[2], karaokeStyle, 8900);
    expect(w1).toBe(w1Same);
    expect(wLast).not.toBe(w1);
  });
});

describe('resolveBlurScratchRect', () => {
  it('clamps padded source rect within canvas bounds at bottom edge to avoid dark border halos', () => {
    const geom = resolveBlurScratchRect(
      { x: 0.05, y: 0.8, width: 0.9, height: 0.2, blurStrength: 20 },
      1080,
      1920,
      4,
    );
    expect(geom).not.toBeNull();
    expect(geom!.srcX).toBeGreaterThanOrEqual(0);
    expect(geom!.srcY).toBeGreaterThanOrEqual(0);
    expect(geom!.srcX + geom!.srcW).toBeLessThanOrEqual(1080);
    expect(geom!.srcY + geom!.srcH).toBeLessThanOrEqual(1920);
    expect(geom!.scratchW).toBeLessThan(geom!.srcW);
    expect(geom!.blurPx).toBeCloseTo(5, 1);
    expect(geom!.innerY + geom!.innerH).toBeLessThanOrEqual(
      geom!.scratchH + 0.01,
    );
  });
});

describe('createFpsDecimator', () => {
  it('keeps native 24fps 1:1 and decimates 60fps to 30fps without losing timeline duration', () => {
    const keepAll = createFpsDecimator(30);
    const kept24: number[] = [];
    for (let i = 0; i < 24; i++) {
      const r = keepAll.evaluate(i / 24, 1 / 24);
      if (r.keep) kept24.push(r.timestampSec);
    }
    expect(kept24).toHaveLength(24);

    const cap30 = createFpsDecimator(30);
    let keptCount = 0;
    let totalDuration = 0;
    for (let i = 0; i < 60; i++) {
      const r = cap30.evaluate(i / 60, 1 / 60);
      if (r.keep) {
        keptCount++;
        totalDuration += r.durationSec;
      }
    }
    expect(keptCount).toBe(30);
    expect(totalDuration).toBeGreaterThan(0.95);
    expect(totalDuration).toBeLessThanOrEqual(1.05);
  });

  it('preserves monotonic timestamps and total span on VFR 23.976fps streams', () => {
    const decimator = createFpsDecimator(30);
    const frameDur = 1001 / 24000;
    let lastTs = -1;
    let kept = 0;
    for (let i = 0; i < 240; i++) {
      const r = decimator.evaluate(i * frameDur, frameDur);
      expect(r.keep).toBe(true);
      expect(r.timestampSec).toBeGreaterThan(lastTs);
      lastTs = r.timestampSec;
      kept++;
    }
    expect(kept).toBe(240);
  });
});

describe('resolveExportDimensions', () => {
  it('downscales 1080p/4K to even 720p dimensions and never upscales smaller inputs', () => {
    expect(
      resolveExportDimensions({ width: 1080, height: 1920 }, '720p'),
    ).toEqual({ width: 720, height: 1280 });
    expect(
      resolveExportDimensions({ width: 1920, height: 1080 }, '720p'),
    ).toEqual({ width: 1280, height: 720 });
    expect(
      resolveExportDimensions({ width: 640, height: 480 }, '720p'),
    ).toEqual({ width: 640, height: 480 });
    expect(
      resolveExportDimensions({ width: 1080, height: 1920 }, 'original'),
    ).toEqual({ width: 1080, height: 1920 });
  });
});

describe('chooseAudioPipelineMode', () => {
  it('routes passthrough, mediabunny-encode, and minimal ffmpeg-fallback accurately', () => {
    expect(
      chooseAudioPipelineMode({
        muted: true,
        volume: 1,
        includeDubbing: false,
        sourceHasAudio: true,
        sourceAudioCodec: 'aac',
        canEncodeAac: true,
      }),
    ).toEqual({ mode: 'none', needsOriginalVideoInFfmpeg: false });

    expect(
      chooseAudioPipelineMode({
        muted: false,
        volume: 1,
        includeDubbing: false,
        sourceHasAudio: true,
        sourceAudioCodec: 'aac',
        canEncodeAac: true,
      }),
    ).toEqual({
      mode: 'mediabunny-passthrough',
      needsOriginalVideoInFfmpeg: false,
    });

    expect(
      chooseAudioPipelineMode({
        muted: false,
        volume: 1,
        includeDubbing: true,
        dubbingAudioMode: 'ducking',
        sourceHasAudio: true,
        sourceAudioCodec: 'aac',
        canEncodeAac: true,
      }),
    ).toEqual({
      mode: 'mediabunny-encode',
      needsOriginalVideoInFfmpeg: false,
    });

    expect(
      chooseAudioPipelineMode({
        muted: false,
        volume: 1,
        includeDubbing: true,
        dubbingAudioMode: 'replace',
        sourceHasAudio: true,
        sourceAudioCodec: 'aac',
        canEncodeAac: false,
      }),
    ).toEqual({
      mode: 'ffmpeg-fallback',
      needsOriginalVideoInFfmpeg: false,
    });

    expect(
      chooseAudioPipelineMode({
        muted: false,
        volume: 1,
        includeDubbing: true,
        dubbingAudioMode: 'ducking',
        sourceHasAudio: true,
        sourceAudioCodec: 'aac',
        canEncodeAac: false,
      }),
    ).toEqual({
      mode: 'ffmpeg-fallback',
      needsOriginalVideoInFfmpeg: true,
    });
  });
});
