import { describe, expect, it } from 'vitest';
import {
  computeDuckedGainAtSec,
  decodeWavToMonoOrStereoPcm,
  estimateExportTelemetry,
  iterateSamplesSafely,
} from './mediabunny-exporter';

function buildTestPcm16Wav(sampleRate: number, samples: number[]): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * numChannels * bitsPerSample) / 8, true);
  view.setUint16(32, (numChannels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return buffer;
}

describe('computeDuckedGainAtSec', () => {
  const intervals = [
    { startMs: 5000, endMs: 7000 },
    { startMs: 7100, endMs: 9000 },
  ];

  it('applies trimStartMs offset and 280ms smooth linear ramps matching preview & FFmpeg', () => {
    // Trim starts at 2.0s => interval 1 is at relSec [3.0, 5.0], ramp starts at 2.72s
    expect(computeDuckedGainAtSec(2.0, intervals, 2000, 0.2, 1.0, 0.28)).toBeCloseTo(1.0, 3);
    // Mid-ramp-in: relSec = 2.86 => 50% between 1.0 and 0.2 => 0.6
    expect(computeDuckedGainAtSec(2.86, intervals, 2000, 0.2, 1.0, 0.28)).toBeCloseTo(0.6, 2);
    // Inside speech interval: fully ducked to 0.2
    expect(computeDuckedGainAtSec(4.0, intervals, 2000, 0.2, 1.0, 0.28)).toBeCloseTo(0.2, 3);
    // Tiny 100ms gap between intervals (5.0..5.1) stays smooth & never drops below duckedVolume
    const between = computeDuckedGainAtSec(5.05, intervals, 2000, 0.2, 1.0, 0.28);
    expect(between).toBeGreaterThanOrEqual(0.2);
    expect(between).toBeLessThan(0.5);
    // After ramp-out (7.0 + 0.28 = 7.28s): back to normal volume 1.0
    expect(computeDuckedGainAtSec(7.5, intervals, 2000, 0.2, 1.0, 0.28)).toBeCloseTo(1.0, 3);
  });
});

describe('decodeWavToMonoOrStereoPcm', () => {
  it('decodes PCM16 RIFF WAV into normalized Float32Array channels without AudioContext', () => {
    const wav = buildTestPcm16Wav(24000, [0, 0.5, -0.5, 1.0, -1.0]);
    const decoded = decodeWavToMonoOrStereoPcm(wav);
    expect(decoded.sampleRate).toBe(24000);
    expect(decoded.channels).toHaveLength(1);
    expect(decoded.length).toBe(5);
    expect(decoded.channels[0]![0]).toBeCloseTo(0, 3);
    expect(decoded.channels[0]![1]).toBeCloseTo(0.5, 3);
    expect(decoded.channels[0]![2]).toBeCloseTo(-0.5, 3);
    expect(decoded.channels[0]![3]).toBeCloseTo(1.0, 3);
    expect(decoded.channels[0]![4]).toBeCloseTo(-1.0, 3);
  });
});

describe('estimateExportTelemetry', () => {
  it('computes realistic fps and remaining ETA and guards edge values', () => {
    expect(
      estimateExportTelemetry({
        processedFrames: 0,
        elapsedMs: 0,
        currentRelSec: 0,
        durationSec: 600,
      }),
    ).toEqual({ fps: 0, etaSeconds: 0 });

    // 300 frames encoded in 2000ms => 150 fps; at 10s of 600s => 59x remaining => 118s ETA
    const t = estimateExportTelemetry({
      processedFrames: 300,
      elapsedMs: 2000,
      currentRelSec: 10,
      durationSec: 600,
    });
    expect(t.fps).toBe(150);
    expect(t.etaSeconds).toBe(118);

    // At end of video => ETA 0
    const end = estimateExportTelemetry({
      processedFrames: 18000,
      elapsedMs: 60000,
      currentRelSec: 600,
      durationSec: 600,
    });
    expect(end.fps).toBe(300);
    expect(end.etaSeconds).toBe(0);
  });
});

describe('iterateSamplesSafely', () => {
  it('closes every yielded sample in finally even when aborted mid-stream', async () => {
    let closedCount = 0;
    const controller = new AbortController();

    async function* fakeStream() {
      for (let i = 0; i < 10; i++) {
        yield {
          id: i,
          close() {
            closedCount++;
          },
        };
      }
    }

    let seen = 0;
    await expect(
      iterateSamplesSafely(
        fakeStream(),
        async (sample) => {
          seen++;
          if (sample.id === 3) {
            controller.abort();
          }
        },
        controller.signal,
      ),
    ).rejects.toThrow();

    expect(seen).toBe(4);
    expect(closedCount).toBe(4);
  });
});
