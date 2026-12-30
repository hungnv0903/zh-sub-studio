# Fast Hybrid Video Export (All Video Lengths) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Speed up client-side `Hybrid (GPU + Audio)` video export by 5×–12× for **all video lengths** — from short 10s–60s TikTok/Douyin clips (cutting cold-start latency to ~2–4 seconds by eliminating `ffmpeg.wasm` boot) up to 10+ minute videos (~45–90 seconds at 1080p) — while keeping peak memory below 600 MB with zero UI lag or background-tab throttling.

**Architecture:** Replace sequential main-thread `HTMLVideoElement.currentTime` seeking (`18,000` random seeks for a 10-minute 30fps video) with a dedicated Web Worker running **Mediabunny** (`BlobSource` + WebCodecs hardware `VideoDecoder` via `VideoSampleSink` → `OffscreenCanvas` composite → WebCodecs hardware `VideoEncoder` via `CanvasSource` → `Mp4OutputFormat`). Eliminate redundant per-frame canvas work (downscaled cropped blur scratch canvas, cached subtitle & pinned-title layers, O(1) cue cursor) and mux audio in the same pass (`EncodedAudioPacketSource` passthrough or WebCodecs AAC `AudioSampleSource`) so `ffmpeg.wasm` is skipped whenever possible and only invoked as a fallback (without writing unused original video bytes into WASM MEMFS).

**Tech Stack:** TypeScript (strict, no `any`), Next.js 16 (App Router / Turbopack), `mediabunny`, WebCodecs API (`VideoDecoder`, `VideoEncoder`, `AudioEncoder`), `OffscreenCanvas`, Module Web Worker, Zustand, `@ffmpeg/ffmpeg` (fallback only), `vitest`.

**Spec:** User request (2026-12-31) + `AGENTS.md` (Engineering Constraints #1 & #5: 100% client-side MP4 export, strict Preview–Export parity across Canvas preview and exported MP4).

## Global Constraints

- **Applies Uniformly to All Video Lengths:** No duration threshold gates the fast pipeline — short clips (including `Xuất thử 10s` and 15–60s Shorts/Reels) and long 10+ minute videos both run through the exact same single-pass Worker + Mediabunny pipeline, skipping `ffmpeg.wasm` cold boot and unnecessary network font fetches when using system fonts.
- **100% Client-Side Export:** Never upload raw `.mp4` video files to `apps/api`; all decoding, compositing, audio mixing, and MP4 encoding happen locally in the browser (`AGENTS.md` #1).
- **Preview–Export Parity:** Exported video must match Studio Canvas preview across subtitle styling, animations (`none`, `fade`, `pop`, `karaoke`), `*keyword*` highlights, Cover Box (`blur`/`solid`), aspect ratio (`original`, `16:9`, `9:16`, `1:1`), `backgroundMode` (`black`/`blur`), zoom/flip/color filters, `fadeInOut`, trim range, volume/mute, AI dubbing (`ducking`/`mix`/`replace`), pinned title, and Logo watermark (`AGENTS.md` #5).
- **Strict TypeScript:** Zero `any` across all new and edited files in `apps/web`.
- **Graceful Fallback:** Unsupported containers/codecs for WebCodecs `VideoDecoder` must automatically fall back to the optimized `HTMLVideoElement` + `VideoEncoder` path; browsers without WebCodecs keep `ffmpeg.wasm` mode untouched.
- **Instant Cancellation & Zero Leaks:** Every decoded `VideoSample` / `VideoFrame` must be closed in `finally`; cancelling aborts immediately and terminates the worker to release GPU/VRAM and RAM.
- **Progress Tracking:** Update `PROGRESS.md` under `2026-12-31` once all tasks pass verification.

## Review Focus

1. **VFR / 23.976fps / 60fps MP4 A/V Sync Drift:** Over 10 minutes, hardcoded `frameIdx / 30` timestamps cause audio drift on 23.976fps or variable-frame-rate Douyin/Bilibili videos; timestamps must derive from actual `sample.timestamp - startSec` and accumulate skipped frame durations when capping 60fps → 30fps (tested in Task 1).
2. **Unsupported Codec / Container (e.g., 10-bit HEVC or exotic MKV):** `videoTrack.canDecode()` returning `false` or decoder setup throwing must fall back seamlessly to the optimized `<video>` WebCodecs path, while `AbortError` must never trigger fallback (tested in Task 4).
3. **AI Dubbing Ducking & Trim Offset Parity:** Mixing original audio + AI dubbing in single-pass Mediabunny mode must shift `duckedIntervals` by `trimStartMs` and match the exact 280 ms smooth linear ramp of preview & `buildFfmpegDuckingVolumeFilter` (tested in Task 3).
4. **Cover Box Blur Edge Bleeding:** Downscaled sub-rect blur touching frame borders (default cover box `y: 0.78, height: 0.20`) must pad the source crop by blur radius clamped to canvas bounds and crop back out cleanly so no dark halo appears at borders (tested in Task 1).
5. **GPU VRAM Exhaustion on 18,000-Frame Videos & Mid-Stream Abort:** Every yielded `VideoSample` must have `.close()` called in `finally` even when aborted mid-iteration (tested in Task 3).

---

### Task 1: Web Vitest Setup + Pure Export Optimization Primitives

**Files:**
- Modify: `apps/web/package.json`
- Create: `apps/web/vitest.config.ts`
- Create: `apps/web/src/lib/export-render-helpers.ts`
- Test: `apps/web/src/lib/export-render-helpers.test.ts`
- Modify: `apps/web/src/lib/subtitle-style.ts`

**Interfaces:**
- Consumes: `SubtitleCue` from `./types`, `BlurBoxConfig`, `DubbingConfig`, `SubtitleStyle`, `VideoEditConfig` from `./subtitle-style`.
- Produces:
  - `export type ExportResolutionPreset = 'original' | '720p'`
  - `export type ExportFpsMode = 'auto30' | 'source'`
  - `export interface BlurScratchGeometry { srcX: number; srcY: number; srcW: number; srcH: number; scratchW: number; scratchH: number; blurPx: number; innerX: number; innerY: number; innerW: number; innerH: number; dstX: number; dstY: number; dstW: number; dstH: number }`
  - `export interface AudioPipelineDecision { mode: 'none' | 'mediabunny-passthrough' | 'mediabunny-encode' | 'ffmpeg-fallback'; needsOriginalVideoInFfmpeg: boolean }`
  - `export function createCueCursor(cues: SubtitleCue[]): { getActiveCue(currentMs: number): SubtitleCue | undefined }`
  - `export function computeSubtitleCacheKey(cue: SubtitleCue | undefined, style: SubtitleStyle, currentMs: number): string | null`
  - `export function resolveBlurScratchRect(box: Pick<BlurBoxConfig, 'x' | 'y' | 'width' | 'height' | 'blurStrength'>, canvasW: number, canvasH: number, scaleDivisor?: number): BlurScratchGeometry | null`
  - `export function createFpsDecimator(maxFps: number | null): { evaluate(timestampSec: number, durationSec: number): { keep: boolean; timestampSec: number; durationSec: number } }`
  - `export function resolveExportDimensions(baseDims: { width: number; height: number }, resolution: ExportResolutionPreset): { width: number; height: number }`
  - `export function chooseAudioPipelineMode(input: { muted: boolean; volume: number; includeDubbing: boolean; dubbingAudioMode?: DubbingConfig['audioMode']; sourceHasAudio: boolean; sourceAudioCodec: string | null; canEncodeAac: boolean }): AudioPipelineDecision`
  - Updated `drawSubtitleOnCanvas(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, text: string, canvasWidth: number, canvasHeight: number, style: SubtitleStyle, overlay?: OverlayConfig, cueProgress?: number, options?: { skipTitle?: boolean }): void` in `apps/web/src/lib/subtitle-style.ts`.

- [x] **Step 1: Add `vitest` to `apps/web` and create `apps/web/vitest.config.ts`**

Run: `npm --prefix apps/web install -D vitest`
Add `"test": "vitest run"` to `scripts` in `apps/web/package.json`.
Create `apps/web/vitest.config.ts` targeting `src/**/*.test.ts` with `environment: 'node'`.

- [x] **Step 2: Write the failing unit tests in `apps/web/src/lib/export-render-helpers.test.ts`**

```ts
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
  { id: 1, startTime: '00:00:01,000', endTime: '00:00:03,000', startMs: 1000, endMs: 3000, zh: '你好', vi: 'Xin chào' },
  { id: 2, startTime: '00:00:03,500', endTime: '00:00:05,000', startMs: 3500, endMs: 5000, zh: '隐藏', vi: 'Ẩn', disabled: true },
  { id: 3, startTime: '00:00:06,000', endTime: '00:00:09,000', startMs: 6000, endMs: 9000, zh: '世界', vi: 'Thế giới rất rộng lớn' },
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
    expect(computeSubtitleCacheKey(undefined, DEFAULT_SUBTITLE_STYLE, 500)).toBeNull();
    const k1 = computeSubtitleCacheKey(sampleCues[0], { ...DEFAULT_SUBTITLE_STYLE, animation: 'none' }, 1100);
    const k2 = computeSubtitleCacheKey(sampleCues[0], { ...DEFAULT_SUBTITLE_STYLE, animation: 'none' }, 2900);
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

    const karaokeStyle = { ...DEFAULT_SUBTITLE_STYLE, animation: 'karaoke' as const };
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
    expect(geom!.innerY + geom!.innerH).toBeLessThanOrEqual(geom!.scratchH + 0.01);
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
});

describe('resolveExportDimensions', () => {
  it('downscales 1080p/4K to even 720p dimensions and never upscales smaller inputs', () => {
    expect(resolveExportDimensions({ width: 1080, height: 1920 }, '720p')).toEqual({ width: 720, height: 1280 });
    expect(resolveExportDimensions({ width: 1920, height: 1080 }, '720p')).toEqual({ width: 1280, height: 720 });
    expect(resolveExportDimensions({ width: 640, height: 480 }, '720p')).toEqual({ width: 640, height: 480 });
    expect(resolveExportDimensions({ width: 1080, height: 1920 }, 'original')).toEqual({ width: 1080, height: 1920 });
  });
});

describe('chooseAudioPipelineMode', () => {
  it('routes passthrough, mediabunny-encode, and minimal ffmpeg-fallback accurately', () => {
    expect(
      chooseAudioPipelineMode({
        muted: true, volume: 1, includeDubbing: false,
        sourceHasAudio: true, sourceAudioCodec: 'aac', canEncodeAac: true,
      }),
    ).toEqual({ mode: 'none', needsOriginalVideoInFfmpeg: false });

    expect(
      chooseAudioPipelineMode({
        muted: false, volume: 1, includeDubbing: false,
        sourceHasAudio: true, sourceAudioCodec: 'aac', canEncodeAac: true,
      }),
    ).toEqual({ mode: 'mediabunny-passthrough', needsOriginalVideoInFfmpeg: false });

    expect(
      chooseAudioPipelineMode({
        muted: false, volume: 1, includeDubbing: true, dubbingAudioMode: 'ducking',
        sourceHasAudio: true, sourceAudioCodec: 'aac', canEncodeAac: true,
      }),
    ).toEqual({ mode: 'mediabunny-encode', needsOriginalVideoInFfmpeg: false });

    expect(
      chooseAudioPipelineMode({
        muted: false, volume: 1, includeDubbing: true, dubbingAudioMode: 'replace',
        sourceHasAudio: true, sourceAudioCodec: 'aac', canEncodeAac: false,
      }),
    ).toEqual({ mode: 'ffmpeg-fallback', needsOriginalVideoInFfmpeg: false });
  });
});
```

- [x] **Step 3: Run test to verify it fails**

Run: `npm --prefix apps/web test`
Expected: FAIL with module `./export-render-helpers` not found.

- [x] **Step 4: Implement `apps/web/src/lib/export-render-helpers.ts` and widen `drawSubtitleOnCanvas` in `apps/web/src/lib/subtitle-style.ts`**

- Implement the 6 exported pure functions in `apps/web/src/lib/export-render-helpers.ts`:
  - `createCueCursor`: pre-filters `!cue.disabled`, tracks `index` pointer, resets to `0` if `currentMs < lastMs`.
  - `computeSubtitleCacheKey`: returns `null` if no text; `static:${cue.id}:${text}` for `animation === 'none'`; steady-state key `anim:${cue.id}:steady:${text}` when `fade`/`pop` has `0.22 <= progress <= 0.86`, otherwise quantizes progress to 2% buckets; `karaoke:${cue.id}:${activeWordCount}:${text}` for `karaoke`.
  - `resolveBlurScratchRect`: computes cover box pixels `(dstX, dstY, dstW, dstH)`, adds `pad = Math.ceil(blurStrength * 1.5)` clamped to `[0, canvasW]` / `[0, canvasH]`, scales by `1 / scaleDivisor` (default `4`), and computes exact inner slice `(innerX, innerY, innerW, innerH)` inside scratch canvas.
  - `createFpsDecimator`: when `maxFps` is `null`, keeps every frame; otherwise enforces minimum interval `minGap = (1 / maxFps) * 0.92` and expands kept frame's `durationSec` to `Math.max(durationSec, 1 / maxFps)` when source frames are denser than `maxFps` (and adjusts previous/accumulated delta so total timeline matches source).
  - `resolveExportDimensions`: if `resolution === '720p'` and `Math.min(width, height) > 720`, scales by `720 / Math.min(width, height)` and rounds both dimensions to even integers `>= 2`.
  - `chooseAudioPipelineMode`: returns `'none'` if `(!includeDubbing && (muted || !sourceHasAudio))`; `'mediabunny-passthrough'` if `!includeDubbing && !muted && Math.abs(volume - 1) <= 0.01 && sourceHasAudio && sourceAudioCodec === 'aac'`; `'mediabunny-encode'` if `canEncodeAac`; otherwise `'ffmpeg-fallback'` with `needsOriginalVideoInFfmpeg: !(includeDubbing && (muted || dubbingAudioMode === 'replace'))`.
- In `apps/web/src/lib/subtitle-style.ts`, widen `drawSubtitleOnCanvas` first parameter from `CanvasRenderingContext2D` to `CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D` and add optional `options?: { skipTitle?: boolean }` that skips the pinned title block when `options?.skipTitle` is `true`.

- [x] **Step 5: Run tests and typecheck**

Run: `npm --prefix apps/web test` and `npm --prefix apps/web run typecheck`
Expected: PASS (all tests in `export-render-helpers.test.ts` pass, 0 TS errors).

- [x] **Step 6: Commit**

```bash
git add apps/web/package.json apps/web/package-lock.json apps/web/vitest.config.ts apps/web/src/lib/export-render-helpers.ts apps/web/src/lib/export-render-helpers.test.ts apps/web/src/lib/subtitle-style.ts
git commit -m "feat(web): add vitest and pure export optimization primitives"
```

---

### Task 2: Install `mediabunny` + Shared High-Speed `CanvasFrameCompositor`

**Files:**
- Modify: `apps/web/package.json`
- Create: `apps/web/src/lib/canvas-frame-compositor.ts`
- Test: `apps/web/src/lib/canvas-frame-compositor.test.ts`

**Interfaces:**
- Consumes: `buildVideoCssFilter`, `drawSubtitleOnCanvas`, `hexToRgba` from `./subtitle-style`; `computeSubtitleCacheKey`, `createCueCursor`, `resolveBlurScratchRect` from `./export-render-helpers`.
- Produces:
  - `export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas`
  - `export type AnyCanvasContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D`
  - `export type FrameDrawCallback = (ctx: AnyCanvasContext2D, cropX: number, cropY: number, cropW: number, cropH: number, dstX: number, dstY: number, dstW: number, dstH: number) => void`
  - `export interface CompositorStats { framesDrawn: number; subtitleRenders: number; subtitleCacheHits: number }`
  - `export function createCanvasFrameCompositor(params: { width: number; height: number; srcWidth: number; srcHeight: number; cues: SubtitleCue[]; style: SubtitleStyle; blurBox: BlurBoxConfig; videoEdit: VideoEditConfig; overlay: OverlayConfig; logoImage: ImageBitmap | HTMLImageElement | null; startSec: number; endSec: number; createCanvas: (w: number, h: number) => AnyCanvas }): { canvas: AnyCanvas; renderFrame(drawSource: FrameDrawCallback, currentSec: number): void; getStats(): CompositorStats }`

- [x] **Step 1: Install `mediabunny` in `apps/web`**

Run: `npm --prefix apps/web install mediabunny`
Expected: `mediabunny` added to `apps/web/package.json` dependencies with 0 errors.

- [x] **Step 2: Write the failing tests in `apps/web/src/lib/canvas-frame-compositor.test.ts`**

Write tests using a lightweight mock canvas/context factory (no DOM required):
1. `caches subtitle layer across static frames and skips subtitle draw when no cue is active`: render 10 frames within cue #1 (1.1s–2.0s) and 5 frames with no cue (0.1s–0.5s); assert `stats.framesDrawn === 15`, `stats.subtitleRenders === 1`, `stats.subtitleCacheHits === 9`.
2. `uses cropped downscale scratch canvas for Cover Box blur instead of full-frame blur`: render 1 frame with `blurBox.enabled = true, mode = 'blur'`; assert scratch canvas dimensions are `< width` and `< height` (approx `1/4` scale) and main canvas `filter` never receives full-frame `blur(${blurStrength}px)`.
3. `pre-renders pinned title once and reuses it across frames`: render 5 frames with `overlay.titleText = 'Tập 1'`; assert `titleCanvas` `fillText` runs once, not 5 times.

- [x] **Step 3: Run test to verify it fails**

Run: `npm --prefix apps/web test`
Expected: FAIL with module `./canvas-frame-compositor` not found.

- [x] **Step 4: Implement `createCanvasFrameCompositor` in `apps/web/src/lib/canvas-frame-compositor.ts`**

- Allocate main canvas (`{ alpha: false, desynchronized: true }` via `getContext('2d', ...)`), `subCanvas` (`width × height`), optional `titleCanvas` (pre-rendered ONCE if `overlay.titleText.trim()` is non-empty), optional `blurScratchCanvas` (sized from `resolveBlurScratchRect(..., 4)`), and optional `bgBlurScratchCanvas` (sized at `1/8` of `width × height` when `backgroundMode === 'blur' && aspectRatio !== 'original'`).
- On `renderFrame(drawSource, currentSec)`:
  1. Fill `#000000` (skip if `drawW === width && drawH === height` and no letterbox).
  2. If `useBlurredBg`, draw source into `1/8` `bgBlurScratchCanvas` with `blur(3px) brightness(0.75)` + flip/colorFilter, then upscale onto main canvas (`imageSmoothingEnabled = true`).
  3. Draw main polished video via `drawSource(...)` with `colorFilter` + `flipH` + `zoom` crop.
  4. If `blurBox.enabled`:
     - `'solid'`: single `fillRect`.
     - `'blur'`: copy ONLY `(srcX, srcY, srcW, srcH)` from main `canvas` onto `blurScratchCanvas` with `filter = blur(${blurPx}px)`, then draw `(innerX, innerY, innerW, innerH)` back to `(dstX, dstY, dstW, dstH)` on main canvas (avoids re-decoding/re-filtering the full video frame!).
  5. Draw optional `logoImage`.
  6. Draw pre-rendered `titleCanvas` if present.
  7. Look up `activeCue = cueCursor.getActiveCue(currentSec * 1000)` and `cacheKey = computeSubtitleCacheKey(...)`. Re-run `drawSubtitleOnCanvas(subCtx, ..., { skipTitle: true })` ONLY when `cacheKey !== lastCacheKey`; draw `subCanvas` onto main canvas only when `cacheKey !== null`.
  8. Apply optional `fadeInOut` 0.5s alpha black rect.

- [x] **Step 5: Run tests and typecheck**

Run: `npm --prefix apps/web test` and `npm --prefix apps/web run typecheck`
Expected: PASS (0 failures, 0 TS errors).

- [x] **Step 6: Commit**

```bash
git add apps/web/package.json apps/web/package-lock.json apps/web/src/lib/canvas-frame-compositor.ts apps/web/src/lib/canvas-frame-compositor.test.ts
git commit -m "feat(web): install mediabunny and add cached CanvasFrameCompositor"
```

---

### Task 3: Sequential WebCodecs + Single-Pass Audio Exporter (`mediabunny-exporter.ts`)

**Files:**
- Create: `apps/web/src/lib/mediabunny-exporter.ts`
- Test: `apps/web/src/lib/mediabunny-exporter.test.ts`

**Interfaces:**
- Consumes: `mediabunny` (`Input`, `Output`, `ALL_FORMATS`, `BlobSource`, `BufferTarget`, `Mp4OutputFormat`, `VideoSampleSink`, `CanvasSource`, `EncodedPacketSink`, `EncodedAudioPacketSource`, `AudioSampleSink`, `AudioSampleSource`, `AudioSample`, `canEncodeAudio`), `createCanvasFrameCompositor` from `./canvas-frame-compositor`, `chooseAudioPipelineMode`, `createFpsDecimator`, `resolveExportDimensions` from `./export-render-helpers`, `resolveOutputDimensions`, `resolveTargetBitrate` from `./subtitle-style` / `./webcodecs-exporter`.
- Produces:
  - `export class MediabunnyUnsupportedCodecError extends Error`
  - `export interface FastExportProgress { percent: number; stage: string; fps?: number; etaSeconds?: number }`
  - `export interface FastExportResult { buffer: ArrayBuffer; audioIncluded: boolean; encodedFrames: number; avgFps: number }`
  - `export function computeDuckedGainAtSec(relSec: number, intervals: FfmpegDuckedInterval[], trimStartMs: number, duckedVolume: number, normalVolume: number, rampSec?: number): number`
  - `export function estimateExportTelemetry(params: { processedFrames: number; elapsedMs: number; currentRelSec: number; durationSec: number }): { fps: number; etaSeconds: number }`
  - `export async function decodeWavToMonoOrStereoPcm(wavBuffer: ArrayBuffer): Promise<{ sampleRate: number; channels: Float32Array[]; length: number }>` (pure RIFF/PCM16 WAV parser so Worker does NOT need `OfflineAudioContext` / `AudioContext`!)
  - `export async function exportVideoWithMediabunny(params: MediabunnyExportParams): Promise<FastExportResult>`

- [x] **Step 1: Write the failing tests in `apps/web/src/lib/mediabunny-exporter.test.ts`**

Test:
1. `computeDuckedGainAtSec` matches smooth 280 ms linear ramp before/during/after intervals, applies `trimStartMs` shift, and merges overlapping intervals without dropping below `duckedVolume`.
2. `decodeWavToMonoOrStereoPcm` decodes a synthetic 16-bit PCM WAV buffer into normalized `Float32Array` channels in `[-1, 1]` with exact sample rate and length (runs in Node / Worker with zero `AudioContext`).
3. `estimateExportTelemetry` computes FPS and remaining ETA accurately and guards against `elapsedMs === 0` or `currentRelSec >= durationSec`.
4. `exportVideoWithMediabunny` closes every yielded `VideoSample` in `finally` when aborted mid-stream (via injectable sink/factory or unit-tested helper `iterateSamplesSafely`).

- [x] **Step 2: Run test to verify it fails**

Run: `npm --prefix apps/web test`
Expected: FAIL with module `./mediabunny-exporter` not found.

- [x] **Step 3: Implement `apps/web/src/lib/mediabunny-exporter.ts`**

- Implement pure helpers (`computeDuckedGainAtSec`, `decodeWavToMonoOrStereoPcm`, `estimateExportTelemetry`, `iterateSamplesSafely`) cleanly without DOM dependencies so the entire file runs in a Web Worker.
- Implement `exportVideoWithMediabunny`:
  1. Open `Input({ formats: ALL_FORMATS, source: new BlobSource(videoFile) })`.
  2. Get `videoTrack = await input.getPrimaryVideoTrack()`. If `!videoTrack || !(await videoTrack.canDecode())`, throw `new MediabunnyUnsupportedCodecError(...)`.
  3. Read `displayWidth` / `displayHeight` (respecting MP4 rotation metadata automatically!), compute `outDims = resolveExportDimensions(resolveOutputDimensions(displayWidth, displayHeight, videoEdit.aspectRatio), resolution)`, and determine `startSec`, `endSec`, `durationSec`.
  4. Probe audio track (`const audioTrack = await input.getPrimaryAudioTrack()`) and `canEncodeAac = await canEncodeAudio('aac')`, then call `chooseAudioPipelineMode(...)`.
  5. Configure `Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })` + `CanvasSource(compositor.canvas, { codec: 'avc', bitrate, hardwareAcceleration: 'prefer-hardware' })` (fallback to `'no-preference'` if hardware config unsupported).
  6. Attach audio track before `await output.start()`:
     - If `'mediabunny-passthrough'`: create `EncodedAudioPacketSource('aac')`, register with `output.addAudioTrack(...)`.
     - If `'mediabunny-encode'`: create `AudioSampleSource({ codec: 'aac', bitrate: 192_000 })` and feed `new AudioSample({ data, format: 'f32-planar', numberOfChannels, sampleRate, timestamp })` chunks (calling `sample.close()` after `await audioSource.add(sample)`), mixing original `AudioSampleSink` PCM + `decodeWavToMonoOrStereoPcm(dubbingBlob)` with `computeDuckedGainAtSec` in fixed 1-second chunks (works natively in Web Worker with zero `AudioContext` and keeps RAM flat even for 10–30 minute videos!).
  7. Stream video via `new VideoSampleSink(videoTrack, { hardwareAcceleration: 'prefer-hardware' }).samples(startSec, endSec)`:
     - Wrap every sample in `try { ... } finally { sample.close(); }`.
     - Apply `fpsDecimator` (`auto30` caps at 30 fps while preserving native 24/25/30 fps 1:1; `source` keeps all frames).
     - Draw via `compositor.renderFrame((ctx, cx, cy, cw, ch, dx, dy, dw, dh) => sample.draw(ctx, cx, cy, cw, ch, dx, dy, dw, dh), sample.timestamp)`.
     - Push frame via `await videoSource.add(relTimestampSec, keptDurationSec, { keyFrame })` (built-in encoder backpressure!).
     - Throttle `onProgress` callbacks (~every 150 ms) with live `fps` and `etaSeconds`.
  8. Stream audio packets (`mediabunny-passthrough`) or mix/encode audio chunks (`mediabunny-encode`) within `[startSec, endSec]`, shifting timestamps by `-startSec` and clamping to `durationSec`.
  9. `await output.finalize()`, dispose `input`, return `{ buffer: target.buffer, audioIncluded, encodedFrames, avgFps }`.

- [x] **Step 4: Run tests and typecheck**

Run: `npm --prefix apps/web test` and `npm --prefix apps/web run typecheck`
Expected: PASS (0 failures, 0 TS errors).

- [x] **Step 5: Commit**

```bash
git add apps/web/src/lib/mediabunny-exporter.ts apps/web/src/lib/mediabunny-exporter.test.ts
git commit -m "feat(web): add sequential WebCodecs Mediabunny exporter with single-pass audio"
```

---

### Task 4: Dedicated Web Worker + Optimized Fallback Wrapper (`hybrid-export.worker.ts` & `webcodecs-exporter.ts`)

**Files:**
- Create: `apps/web/src/lib/hybrid-export.worker.ts`
- Modify: `apps/web/src/lib/webcodecs-exporter.ts`
- Test: `apps/web/src/lib/webcodecs-exporter.test.ts`

**Interfaces:**
- Consumes: `exportVideoWithMediabunny`, `MediabunnyUnsupportedCodecError` from `./mediabunny-exporter`; `createCanvasFrameCompositor` from `./canvas-frame-compositor`; `ExportFpsMode`, `ExportResolutionPreset`, `resolveExportDimensions` from `./export-render-helpers`.
- Produces:
  - Worker message protocol (`HybridWorkerRequest` / `HybridWorkerResponse`) in `apps/web/src/lib/hybrid-export.worker.ts`.
  - `export interface FastHybridExportResult { blob: Blob; audioIncluded: boolean; avgFps?: number }`
  - `export async function exportVideoFastHybrid(params: FastHybridExportParams): Promise<FastHybridExportResult>` in `apps/web/src/lib/webcodecs-exporter.ts`.
  - Upgraded fallback `exportVideoWithWebCodecs` using `createCanvasFrameCompositor`, `hardwareAcceleration: 'prefer-hardware'`, and `encoder.encodeQueueSize <= 6` backpressure.

- [x] **Step 1: Write the failing tests in `apps/web/src/lib/webcodecs-exporter.test.ts`**

Test:
1. `runWithHybridFallback` falls back to secondary runner when primary throws `MediabunnyUnsupportedCodecError`.
2. `runWithHybridFallback` does NOT fall back when primary throws `AbortError` (rethrows abort immediately).
3. `resolveTargetBitrate` scales down accurately when exporting at `720p` vs `1080p` and `balanced` vs `high`.

- [x] **Step 2: Run test to verify it fails**

Run: `npm --prefix apps/web test`
Expected: FAIL with `runWithHybridFallback` not exported.

- [x] **Step 3: Create `apps/web/src/lib/hybrid-export.worker.ts` and update `apps/web/src/lib/webcodecs-exporter.ts`**

- In `apps/web/src/lib/hybrid-export.worker.ts`:
  - Listen for `'start'` message containing `{ videoFile, logoFile, dubbingBlob, dubbingConfig, duckedIntervals, cues, style, blurBox, videoEdit, overlay, quality, resolution, fpsMode, fontUrl }`.
  - Minimize short-video startup latency: skip fetching `fontUrl` when `style.fontFamily` is a standard system font (`Arial`, `Helvetica`, `Segoe UI`, `Roboto`, `sans-serif`, `serif`, `monospace`), cache any fetched `FontFace` across runs inside the worker, and decode `logoImage = logoFile ? await createImageBitmap(logoFile) : null`.
  - Run `exportVideoWithMediabunny(...)` with `createCanvas: (w, h) => new OffscreenCanvas(w, h)`.
  - Post `'progress'` messages (`{ percent, stage, fps, etaSeconds }`), `'done'` with `{ buffer, audioIncluded, avgFps }` transferring `[buffer]` zero-copy, or `'error'` with `{ message, unsupportedCodec: err instanceof MediabunnyUnsupportedCodecError }`.
  - On `'cancel'` message, abort the worker's `AbortController` immediately.
- In `apps/web/src/lib/webcodecs-exporter.ts`:
  - Export `runWithHybridFallback<T>(primary, fallback, signal)` and `exportVideoFastHybrid(params)`:
    - Keeps a warm reusable module `Worker` (`new Worker(new URL('./hybrid-export.worker.ts', import.meta.url), { type: 'module' })`) so consecutive short-clip exports start instantly without Worker boot overhead (only terminating & recreating the Worker on explicit cancel or fatal worker error) when `typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof VideoDecoder !== 'undefined'`.
    - On `signal` abort, posts `'cancel'` and terminates the worker immediately in `finally` (clearing the cached warm worker handle).
    - If worker reports `unsupportedCodec: true` (or worker unavailable), seamlessly falls back to `exportVideoWithWebCodecs(...)` returning `{ blob, audioIncluded: false }`.
  - Upgrade `exportVideoWithWebCodecs` fallback to use `createCanvasFrameCompositor`, `resolveExportDimensions`, `hardwareAcceleration: 'prefer-hardware'` (with `'no-preference'` fallback), and backpressure (`while (encoder.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 4))`).

- [x] **Step 4: Run tests and typecheck**

Run: `npm --prefix apps/web test` and `npm --prefix apps/web run typecheck`
Expected: PASS (0 failures, 0 TS errors).

- [x] **Step 5: Commit**

```bash
git add apps/web/src/lib/hybrid-export.worker.ts apps/web/src/lib/webcodecs-exporter.ts apps/web/src/lib/webcodecs-exporter.test.ts
git commit -m "feat(web): run fast hybrid Mediabunny export inside dedicated Web Worker"
```

---

### Task 5: Wire Single-Pass Hybrid + Zero-Waste FFmpeg Fallback into `export-manager.ts` & `local-media-store.ts`

**Files:**
- Modify: `apps/web/src/lib/local-media-store.ts`
- Modify: `apps/web/src/lib/export-manager.ts`

**Interfaces:**
- Consumes: `exportVideoFastHybrid` from `./webcodecs-exporter`; `ExportFpsMode`, `ExportResolutionPreset` from `./export-render-helpers`.
- Produces:
  - Extended `StoredExportCache` with optional `resolution?: ExportResolutionPreset; fpsMode?: ExportFpsMode` (100% backward-compatible with older cached records).
  - Extended `ExportJobInput` with `resolution: ExportResolutionPreset; fpsMode: ExportFpsMode`.
  - Extended `ActiveExportJob` with `resolution: ExportResolutionPreset; fpsMode: ExportFpsMode; fps?: number; etaSeconds?: number`.

- [x] **Step 1: Update `StoredExportCache` in `apps/web/src/lib/local-media-store.ts`**

Add optional fields `resolution?: 'original' | '720p'` and `fpsMode?: 'auto30' | 'source'` to `StoredExportCache` and accept them in `saveExportCacheForProject`.

- [x] **Step 2: Update `apps/web/src/lib/export-manager.ts`**

- Add `resolution` & `fpsMode` to `ExportJobInput` and `ActiveExportJob`, plus optional `fps?: number` and `etaSeconds?: number` to `ActiveExportJob` (updated via `updateProgress(progress, stage, telemetry?)`).
- In `snapshot.engine === 'hybrid'`:
  1. Call `exportVideoFastHybrid(...)` passing `dubbingBlob`, `dubbingConfig`, `duckedIntervals`, `resolution`, `fpsMode`, `quality`, `signal`, and telemetry progress callback.
  2. If `result.audioIncluded || (effectiveVideoEdit.muted && !includeDubbing)`, call `await finishWithBlob(result.blob)` immediately — **skipping `ffmpeg.wasm` completely!**
  3. Otherwise (fallback audio mux via `ffmpeg.wasm -c:v copy`): check `const needsOrigFile = !(includeDubbing && (effectiveVideoEdit.muted || snapshot.dubbingConfig?.audioMode === 'replace'))`; **only** call `ffmpeg.writeFile(origInputName, ...)` and include `origInputName` in `tempFiles` when `needsOrigFile` is `true` (saves hundreds of MB in WASM MEMFS during `replace` mode!).
- Save `resolution` and `fpsMode` in `saveExportCacheForProject(...)`.

- [x] **Step 3: Run tests, typecheck, and lint**

Run: `npm --prefix apps/web test`, `npm --prefix apps/web run typecheck`, `npm --prefix apps/web run lint`
Expected: PASS (0 errors, 0 warnings).

- [x] **Step 4: Commit**

```bash
git add apps/web/src/lib/local-media-store.ts apps/web/src/lib/export-manager.ts
git commit -m "feat(web): wire single-pass worker export and skip unused ffmpeg video copy"
```

---

### Task 6: Export Modal Controls (`720p Nhanh`, `Tối đa 30 fps`, Live FPS & ETA) + Full Build Verification

**Files:**
- Modify: `apps/web/src/components/studio/video-burn-in-dialog.tsx`
- Modify: `PROGRESS.md`

**Interfaces:**
- Consumes: `ExportResolutionPreset`, `ExportFpsMode`, `resolveExportDimensions` from `@/lib/export-render-helpers`; updated `useExportManagerStore` (`resolution`, `fpsMode`, `fps`, `etaSeconds`).
- Produces: Creator-facing resolution/FPS selectors and live speed/ETA display inside `VideoBurnInDialog`.

- [x] **Step 1: Update `apps/web/src/components/studio/video-burn-in-dialog.tsx`**

- Add state `resolution: ExportResolutionPreset` (default `'original'`) and `fpsMode: ExportFpsMode` (default `'auto30'`), hydrated from `cachedExport?.resolution ?? 'original'` and `cachedExport?.fpsMode ?? 'auto30'`.
- Compute `effectiveExportDims = engine === 'hybrid' ? resolveExportDimensions(outDims, resolution) : outDims` and pass `effectiveExportDims` into `resolveTargetBitrate(...)` and header resolution badge.
- Include `resolution` and `fpsMode` in `isSameSettingsAsCached` (for Hybrid mode) and in `startBackgroundExport({ ..., resolution, fpsMode })`.
- Render two compact pill toggles under Hybrid settings:
  - **Độ phân giải:** `Gốc (${outDims.width}×${outDims.height})` vs `720p Nhanh` (disabled/hidden when input short side is already `<= 720px`).
  - **Khung hình:** `Tối đa 30 fps (Nhanh)` vs `Giữ nguyên gốc`.
- Update progress banner to show live telemetry when present: e.g. `142 fps · còn ~0m 52s` formatted cleanly as `formatEta(etaSeconds)`.
- Update Hybrid card description to reflect Worker GPU Decode + Encode + single-pass audio.

- [x] **Step 2: Run full verification suite**

Run:
- `npm --prefix apps/web test`
- `npm --prefix apps/web run typecheck`
- `npm --prefix apps/web run lint`
- `npm --prefix apps/web run build`
Expected: All 4 commands PASS with 0 errors and 0 warnings (including Next.js Turbopack Worker bundling).

- [x] **Step 3: Update `PROGRESS.md` and commit**

Append a `2026-12-31` milestone entry in `PROGRESS.md` summarizing the fast Hybrid export optimization and verification results.

```bash
git add apps/web/src/components/studio/video-burn-in-dialog.tsx PROGRESS.md
git commit -m "feat(web): add 720p/fps fast export controls and live speed telemetry"
```
