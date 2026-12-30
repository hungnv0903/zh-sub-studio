import { describe, expect, it } from 'vitest';
import {
  createCanvasFrameCompositor,
  type AnyCanvas,
  type AnyCanvasContext2D,
} from './canvas-frame-compositor';
import {
  DEFAULT_BLUR_BOX,
  DEFAULT_OVERLAY_CONFIG,
  DEFAULT_SUBTITLE_STYLE,
  DEFAULT_VIDEO_EDIT,
} from './subtitle-style';
import type { SubtitleCue } from './types';

interface RecordedCanvas {
  width: number;
  height: number;
  filtersApplied: string[];
  fillTextCalls: number;
  drawImageCalls: number;
  canvas: AnyCanvas;
}

function createMockCanvasFactory() {
  const created: RecordedCanvas[] = [];

  const createCanvas = (width: number, height: number): AnyCanvas => {
    const record: RecordedCanvas = {
      width,
      height,
      filtersApplied: [],
      fillTextCalls: 0,
      drawImageCalls: 0,
      canvas: null as unknown as AnyCanvas,
    };

    let currentFilter = 'none';
    const ctx = {
      get filter() {
        return currentFilter;
      },
      set filter(v: string) {
        currentFilter = v;
        if (v && v !== 'none') {
          record.filtersApplied.push(v);
        }
      },
      fillStyle: '#000000',
      strokeStyle: '#000000',
      font: '700 24px Arial',
      textAlign: 'center',
      textBaseline: 'middle',
      lineJoin: 'round',
      miterLimit: 2,
      lineWidth: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      globalAlpha: 1,
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      save() {},
      restore() {
        currentFilter = 'none';
      },
      translate() {},
      scale() {},
      beginPath() {},
      rect() {},
      roundRect() {},
      clip() {},
      fill() {},
      clearRect() {},
      fillRect() {},
      strokeText() {},
      fillText() {
        record.fillTextCalls++;
      },
      measureText(s: string) {
        return { width: s.length * 10 };
      },
      drawImage() {
        record.drawImageCalls++;
      },
    } as unknown as AnyCanvasContext2D;

    const fakeCanvas = {
      width,
      height,
      getContext() {
        return ctx;
      },
    } as unknown as AnyCanvas;

    record.canvas = fakeCanvas;
    created.push(record);
    return fakeCanvas;
  };

  return { createCanvas, created };
}

const sampleCues: SubtitleCue[] = [
  {
    id: 1,
    startTime: '00:00:01,000',
    endTime: '00:00:03,000',
    startMs: 1000,
    endMs: 3000,
    zh: '你好',
    vi: 'Xin chào mọi người',
  },
];

describe('createCanvasFrameCompositor', () => {
  it('caches subtitle layer across static frames and skips subtitle draw when no cue is active', () => {
    const { createCanvas } = createMockCanvasFactory();
    const compositor = createCanvasFrameCompositor({
      width: 1080,
      height: 1920,
      srcWidth: 1080,
      srcHeight: 1920,
      cues: sampleCues,
      style: { ...DEFAULT_SUBTITLE_STYLE, animation: 'none' },
      blurBox: { ...DEFAULT_BLUR_BOX, enabled: false },
      videoEdit: { ...DEFAULT_VIDEO_EDIT },
      overlay: { ...DEFAULT_OVERLAY_CONFIG },
      logoImage: null,
      startSec: 0,
      endSec: 10,
      createCanvas,
    });

    const noopDraw = () => {};
    // 5 frames before cue starts (no active cue)
    for (let i = 0; i < 5; i++) {
      compositor.renderFrame(noopDraw, 0.1 * (i + 1));
    }
    // 10 frames inside cue #1
    for (let i = 0; i < 10; i++) {
      compositor.renderFrame(noopDraw, 1.1 + 0.1 * i);
    }

    const stats = compositor.getStats();
    expect(stats.framesDrawn).toBe(15);
    expect(stats.subtitleRenders).toBe(1);
    expect(stats.subtitleCacheHits).toBe(9);
  });

  it('uses cropped downscale scratch canvas for Cover Box blur instead of full-frame blur', () => {
    const { createCanvas, created } = createMockCanvasFactory();
    const compositor = createCanvasFrameCompositor({
      width: 1080,
      height: 1920,
      srcWidth: 1080,
      srcHeight: 1920,
      cues: [],
      style: DEFAULT_SUBTITLE_STYLE,
      blurBox: { ...DEFAULT_BLUR_BOX, enabled: true, mode: 'blur', blurStrength: 20 },
      videoEdit: DEFAULT_VIDEO_EDIT,
      overlay: DEFAULT_OVERLAY_CONFIG,
      logoImage: null,
      startSec: 0,
      endSec: 5,
      createCanvas,
    });

    compositor.renderFrame(() => {}, 1.0);

    const mainCanvas = created[0]!;
    const blurScratch = created.find(
      (c) => c.width < 1080 && c.height < 1920 && c.filtersApplied.some((f) => f.includes('blur(')),
    );
    expect(blurScratch).toBeDefined();
    expect(blurScratch!.width).toBeLessThan(400);
    expect(blurScratch!.height).toBeLessThan(200);
    expect(mainCanvas.filtersApplied.some((f) => f.includes('blur(20px)'))).toBe(false);
  });

  it('pre-renders pinned title once and reuses it across frames', () => {
    const { createCanvas, created } = createMockCanvasFactory();
    const compositor = createCanvasFrameCompositor({
      width: 1080,
      height: 1920,
      srcWidth: 1080,
      srcHeight: 1920,
      cues: [],
      style: DEFAULT_SUBTITLE_STYLE,
      blurBox: { ...DEFAULT_BLUR_BOX, enabled: false },
      videoEdit: DEFAULT_VIDEO_EDIT,
      overlay: { ...DEFAULT_OVERLAY_CONFIG, titleText: 'Tập 1 - Mở đầu' },
      logoImage: null,
      startSec: 0,
      endSec: 5,
      createCanvas,
    });

    for (let i = 0; i < 5; i++) {
      compositor.renderFrame(() => {}, i * 0.5);
    }

    const totalTitleFillTexts = created.reduce((sum, c) => sum + c.fillTextCalls, 0);
    expect(totalTitleFillTexts).toBe(1);
  });
});
