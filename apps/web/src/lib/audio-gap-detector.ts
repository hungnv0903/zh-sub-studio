export type SpeechGapKind = 'intro' | 'mid' | 'outro';

export interface TimeSpanLike {
  startMs: number;
  endMs: number;
}

export interface UncoveredTimeGap {
  kind: SpeechGapKind;
  startMs: number;
  endMs: number;
  durationMs: number;
}

export interface DetectedSpeechGap extends UncoveredTimeGap {
  activeRatio: number;
  peakRms: number;
  score: number;
}

export interface GapDetectionOptions {
  minGapMs?: number;
  minOutroGapMs?: number;
  maxGaps?: number;
  maxSliceMs?: number;
  padMs?: number;
}

const DEFAULT_MIN_GAP_MS = 4_000;
const DEFAULT_MIN_OUTRO_GAP_MS = 4_500;
const DEFAULT_MAX_GAPS = 5;
const DEFAULT_MAX_SLICE_MS = 45_000;
const DEFAULT_PAD_MS = 300;
const FRAME_MS = 50;
const EDGE_MARGIN_MS = 150;

export function findUncoveredTimeGaps(
  cues: TimeSpanLike[],
  totalDurationMs: number,
  options: Pick<GapDetectionOptions, 'minGapMs' | 'minOutroGapMs'> = {},
): UncoveredTimeGap[] {
  const safeTotal = Math.max(0, Math.round(totalDurationMs));
  const minGapMs = options.minGapMs ?? DEFAULT_MIN_GAP_MS;
  const minOutroGapMs = options.minOutroGapMs ?? DEFAULT_MIN_OUTRO_GAP_MS;
  if (safeTotal < minGapMs) return [];

  const sorted = [...cues]
    .filter((c) => Number.isFinite(c.startMs) && Number.isFinite(c.endMs))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  if (sorted.length === 0) {
    return [
      {
        kind: 'intro',
        startMs: 0,
        endMs: safeTotal,
        durationMs: safeTotal,
      },
    ];
  }

  const gaps: UncoveredTimeGap[] = [];
  const firstStart = Math.max(0, Math.round(sorted[0]!.startMs));
  if (firstStart >= minGapMs) {
    gaps.push({
      kind: 'intro',
      startMs: 0,
      endMs: firstStart,
      durationMs: firstStart,
    });
  }

  let coveredEnd = Math.max(firstStart, Math.round(sorted[0]!.endMs));
  for (let i = 1; i < sorted.length; i++) {
    const currStart = Math.max(0, Math.round(sorted[i]!.startMs));
    const currEnd = Math.max(currStart, Math.round(sorted[i]!.endMs));
    const gapDur = currStart - coveredEnd;
    if (gapDur >= minGapMs) {
      gaps.push({
        kind: 'mid',
        startMs: coveredEnd,
        endMs: currStart,
        durationMs: gapDur,
      });
    }
    if (currEnd > coveredEnd) {
      coveredEnd = currEnd;
    }
  }

  const outroDur = safeTotal - coveredEnd;
  if (outroDur >= minOutroGapMs) {
    gaps.push({
      kind: 'outro',
      startMs: coveredEnd,
      endMs: safeTotal,
      durationMs: outroDur,
    });
  }

  return gaps;
}

/**
 * Computes pre-emphasized vocal-band frame RMS values over [startMs, endMs].
 * High-pass pre-emphasis (y[n] = x[n] - 0.85 * x[n-1]) attenuates low rumble/bass BGM
 * while preserving speech energy (~300-4000 Hz).
 */
function measureVocalBandFrames(
  samples: Float32Array,
  sampleRate: number,
  startMs: number,
  endMs: number,
): number[] {
  if (samples.length === 0 || sampleRate <= 0) return [];
  const innerStartMs = startMs + EDGE_MARGIN_MS;
  const innerEndMs = endMs - EDGE_MARGIN_MS;
  const effStartMs = innerEndMs > innerStartMs + FRAME_MS ? innerStartMs : startMs;
  const effEndMs = innerEndMs > innerStartMs + FRAME_MS ? innerEndMs : endMs;

  const startSample = Math.max(0, Math.floor((effStartMs / 1000) * sampleRate));
  const endSample = Math.min(samples.length, Math.floor((effEndMs / 1000) * sampleRate));
  const frameLen = Math.max(16, Math.round((FRAME_MS / 1000) * sampleRate));
  if (endSample - startSample < frameLen) return [];

  const frameRms: number[] = [];
  for (let pos = startSample; pos + frameLen <= endSample; pos += frameLen) {
    let sumSq = 0;
    let prev = pos > 0 ? samples[pos - 1]! : samples[pos]!;
    for (let i = pos; i < pos + frameLen; i++) {
      const curr = samples[i]!;
      const emph = curr - 0.85 * prev;
      sumSq += emph * emph;
      prev = curr;
    }
    frameRms.push(Math.sqrt(sumSq / frameLen));
  }
  return frameRms;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx]!;
}

function estimateSpeechBaselineRms(
  samples: Float32Array,
  sampleRate: number,
  cues: TimeSpanLike[],
): number {
  const cueFrames: number[] = [];
  // Sample up to 24 evenly distributed cues to calibrate video's typical vocal loudness
  const step = Math.max(1, Math.floor(cues.length / 24));
  for (let i = 0; i < cues.length; i += step) {
    const c = cues[i]!;
    const frames = measureVocalBandFrames(samples, sampleRate, c.startMs, c.endMs);
    for (const f of frames) {
      if (f > 0.005) cueFrames.push(f);
    }
  }

  if (cueFrames.length >= 6) {
    return percentile(cueFrames, 0.7);
  }

  // Fallback to global signal 80th percentile if cue list was very sparse
  const totalMs = (samples.length / sampleRate) * 1000;
  const allFrames = measureVocalBandFrames(samples, sampleRate, 0, totalMs);
  return percentile(allFrames, 0.8);
}

function splitGapToMaxSlice(
  gap: UncoveredTimeGap,
  maxSliceMs: number,
): UncoveredTimeGap[] {
  if (gap.durationMs <= maxSliceMs) return [gap];
  const parts: UncoveredTimeGap[] = [];
  let cursor = gap.startMs;
  while (cursor < gap.endMs) {
    const nextEnd = Math.min(gap.endMs, cursor + maxSliceMs);
    const dur = nextEnd - cursor;
    if (dur >= 2_500) {
      parts.push({
        kind: cursor === gap.startMs ? gap.kind : 'mid',
        startMs: cursor,
        endMs: nextEnd,
        durationMs: dur,
      });
    }
    cursor = nextEnd;
  }
  return parts;
}

/**
 * Pure, deterministic detector that identifies uncovered gaps containing audible
 * speech-band energy (skipping genuinely silent stretches), splits oversized gaps,
 * prioritizes intro + highest speech activity, and returns chronological rescue slices.
 */
export function selectPrioritySpeechGaps(
  samples: Float32Array,
  sampleRate: number,
  cues: TimeSpanLike[],
  options: GapDetectionOptions = {},
): DetectedSpeechGap[] {
  if (samples.length === 0 || sampleRate <= 0) return [];
  const totalDurationMs = Math.round((samples.length / sampleRate) * 1000);
  const maxGaps = options.maxGaps ?? DEFAULT_MAX_GAPS;
  const maxSliceMs = options.maxSliceMs ?? DEFAULT_MAX_SLICE_MS;
  const padMs = options.padMs ?? DEFAULT_PAD_MS;

  const rawGaps = findUncoveredTimeGaps(cues, totalDurationMs, options);
  if (rawGaps.length === 0) return [];

  const baselineRms = estimateSpeechBaselineRms(samples, sampleRate, cues);
  const activeThreshold = Math.max(0.012, baselineRms * 0.22);
  const peakThreshold = Math.max(0.018, baselineRms * 0.28);

  const candidates: DetectedSpeechGap[] = [];

  for (const rawGap of rawGaps) {
    const slices = splitGapToMaxSlice(rawGap, maxSliceMs);
    for (const slice of slices) {
      const frames = measureVocalBandFrames(
        samples,
        sampleRate,
        slice.startMs,
        slice.endMs,
      );
      if (frames.length === 0) continue;

      let activeCount = 0;
      for (const f of frames) {
        if (f >= activeThreshold) activeCount++;
      }
      const activeRatio = activeCount / frames.length;
      const peakRms = percentile(frames, 0.9);
      const activeDurationMs = activeRatio * slice.durationMs;

      // Require clear vocal-band energy for at least ~600ms inside the gap
      const hasSpeechEnergy =
        peakRms >= peakThreshold &&
        (activeRatio >= 0.12 || activeDurationMs >= 900);

      if (!hasSpeechEnergy) continue;

      const paddedStart = Math.max(0, slice.startMs - padMs);
      const paddedEnd = Math.min(totalDurationMs, slice.endMs + padMs);
      const introBonus = slice.kind === 'intro' ? 100_000 : 0;
      const score = introBonus + activeDurationMs * Math.max(0.05, peakRms);

      candidates.push({
        kind: slice.kind,
        startMs: paddedStart,
        endMs: paddedEnd,
        durationMs: paddedEnd - paddedStart,
        activeRatio,
        peakRms,
        score,
      });
    }
  }

  if (candidates.length === 0) return [];

  const selected = candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, maxGaps)
    .sort((a, b) => a.startMs - b.startMs);

  return selected;
}

/**
 * Decodes the already-extracted lightweight 16kHz MP3 strictly client-side via Web Audio API
 * (<200ms) and detects all uncovered gaps that contain audible speech-band energy.
 */
export async function detectSpeechGapsFromAudioFile(
  audioFile: File,
  cues: TimeSpanLike[],
  options: GapDetectionOptions = {},
): Promise<DetectedSpeechGap[]> {
  const minGapMs = options.minGapMs ?? DEFAULT_MIN_GAP_MS;
  const fallbackIntroOnly = (): DetectedSpeechGap[] => {
    const firstStart = cues[0]?.startMs ?? 0;
    if (cues.length > 0 && firstStart >= minGapMs) {
      const endMs = Math.min(90_000, Math.max(5_000, Math.round(firstStart + 400)));
      return [
        {
          kind: 'intro',
          startMs: 0,
          endMs,
          durationMs: endMs,
          activeRatio: 0.5,
          peakRms: 0.1,
          score: 100_000,
        },
      ];
    }
    return [];
  };

  if (typeof window === 'undefined') {
    return fallbackIntroOnly();
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    return fallbackIntroOnly();
  }

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const arrayBuffer = await audioFile.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const channelData = decoded.getChannelData(0);
    return selectPrioritySpeechGaps(channelData, decoded.sampleRate, cues, options);
  } catch {
    return fallbackIntroOnly();
  } finally {
    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // ignore audio context close failure
      }
    }
  }
}
