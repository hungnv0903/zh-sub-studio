import { describe, expect, it } from 'vitest';
import {
  findUncoveredTimeGaps,
  selectPrioritySpeechGaps,
} from './audio-gap-detector';

function makePcm(
  durationSec: number,
  sampleRate: number,
  fillSegments: Array<{
    startSec: number;
    endSec: number;
    amplitude: number;
    freqHz?: number;
  }>,
): Float32Array {
  const totalSamples = Math.round(durationSec * sampleRate);
  const out = new Float32Array(totalSamples);
  for (const seg of fillSegments) {
    const from = Math.max(0, Math.floor(seg.startSec * sampleRate));
    const to = Math.min(totalSamples, Math.floor(seg.endSec * sampleRate));
    const freq = seg.freqHz ?? 750; // Mid vocal frequency band
    for (let i = from; i < to; i++) {
      // Simulate speech syllable envelope modulation (~4 Hz)
      const env = 0.55 + 0.45 * Math.sin((2 * Math.PI * 4 * i) / sampleRate);
      out[i] =
        (out[i] ?? 0) +
        seg.amplitude * env * Math.sin((2 * Math.PI * freq * i) / sampleRate);
    }
  }
  return out;
}

describe('audio-gap-detector', () => {
  it('finds uncovered intro, mid-video, and outro gaps >= minGapMs', () => {
    const cues = [
      { startMs: 12_000, endMs: 15_000 },
      { startMs: 16_000, endMs: 19_000 },
      // 18-second mid gap (19s -> 37s)
      { startMs: 37_000, endMs: 41_000 },
    ];

    const gaps = findUncoveredTimeGaps(cues, 55_000, { minGapMs: 4_000 });
    expect(gaps).toHaveLength(3);
    expect(gaps[0]).toMatchObject({ kind: 'intro', startMs: 0, endMs: 12_000 });
    expect(gaps[1]).toMatchObject({ kind: 'mid', startMs: 19_000, endMs: 37_000 });
    expect(gaps[2]).toMatchObject({ kind: 'outro', startMs: 41_000, endMs: 55_000 });
  });

  it('ignores genuinely silent gaps while detecting mid-video gaps with audible vocal-band speech', () => {
    const sampleRate = 8000;
    const cues = [
      { startMs: 0, endMs: 5_000 },
      // Gap 1: 5s -> 15s (pure dead silence — MUST be skipped!)
      { startMs: 15_000, endMs: 20_000 },
      // Gap 2: 20s -> 35s (character speaks clearly at 22s..31s — MUST be detected!)
      { startMs: 35_000, endMs: 40_000 },
    ];

    const samples = makePcm(40, sampleRate, [
      { startSec: 0.5, endSec: 4.5, amplitude: 0.25, freqHz: 800 },
      { startSec: 15.5, endSec: 19.5, amplitude: 0.25, freqHz: 800 },
      // Uncovered dialogue inside Gap 2!
      { startSec: 22.0, endSec: 31.0, amplitude: 0.22, freqHz: 900 },
      { startSec: 35.5, endSec: 39.5, amplitude: 0.25, freqHz: 800 },
    ]);

    const detected = selectPrioritySpeechGaps(samples, sampleRate, cues, {
      minGapMs: 4_000,
      maxGaps: 5,
    });

    expect(detected).toHaveLength(1);
    expect(detected[0]!.kind).toBe('mid');
    // Includes gentle padding around [20_000, 35_000]
    expect(detected[0]!.startMs).toBeLessThanOrEqual(20_000);
    expect(detected[0]!.endMs).toBeGreaterThanOrEqual(35_000);
    expect(detected[0]!.activeRatio).toBeGreaterThan(0.2);
  });

  it('caps total priority gaps to maxGaps, splits oversized >45s gaps, and always prioritizes intro gaps', () => {
    const sampleRate = 4000;
    const cues = [
      { startMs: 10_000, endMs: 12_000 }, // Intro gap 0..10s
      { startMs: 25_000, endMs: 27_000 }, // Mid gap 12..25s
      { startMs: 45_000, endMs: 47_000 }, // Mid gap 27..45s
      { startMs: 110_000, endMs: 112_000 }, // Huge 63s mid gap 47..110s -> split <= 45s
    ];

    const samples = makePcm(112, sampleRate, [
      { startSec: 1, endSec: 9, amplitude: 0.18, freqHz: 700 },
      { startSec: 10, endSec: 12, amplitude: 0.25, freqHz: 700 },
      { startSec: 14, endSec: 23, amplitude: 0.25, freqHz: 800 },
      { startSec: 25, endSec: 27, amplitude: 0.25, freqHz: 700 },
      { startSec: 29, endSec: 43, amplitude: 0.28, freqHz: 850 },
      { startSec: 45, endSec: 47, amplitude: 0.25, freqHz: 700 },
      { startSec: 50, endSec: 106, amplitude: 0.26, freqHz: 800 },
    ]);

    const detected = selectPrioritySpeechGaps(samples, sampleRate, cues, {
      minGapMs: 4_000,
      maxGaps: 3,
      maxSliceMs: 45_000,
    });

    expect(detected.length).toBeLessThanOrEqual(3);
    expect(detected[0]!.kind).toBe('intro');
    for (const gap of detected) {
      expect(gap.endMs - gap.startMs).toBeLessThanOrEqual(46_000);
    }
    // Chronological order for clean sequential progress UI
    for (let i = 1; i < detected.length; i++) {
      expect(detected[i]!.startMs).toBeGreaterThanOrEqual(detected[i - 1]!.startMs);
    }
  });
});
