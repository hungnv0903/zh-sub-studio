import { describe, expect, it } from 'vitest';
import { MediabunnyUnsupportedCodecError } from './mediabunny-exporter';
import {
  resolveTargetBitrate,
  runWithHybridFallback,
} from './webcodecs-exporter';

describe('runWithHybridFallback', () => {
  it('falls back to secondary runner when primary throws MediabunnyUnsupportedCodecError', async () => {
    let fallbackCalled = false;
    const result = await runWithHybridFallback(
      async () => {
        throw new MediabunnyUnsupportedCodecError('HEVC 10-bit unsupported');
      },
      async () => {
        fallbackCalled = true;
        return 'fallback-ok';
      },
    );
    expect(fallbackCalled).toBe(true);
    expect(result).toBe('fallback-ok');
  });

  it('never triggers fallback when aborted (AbortError rethrows immediately)', async () => {
    let fallbackCalled = false;
    const controller = new AbortController();
    controller.abort();

    await expect(
      runWithHybridFallback(
        async () => {
          throw new DOMException('Đã hủy xuất video.', 'AbortError');
        },
        async () => {
          fallbackCalled = true;
          return 'should-not-run';
        },
        controller.signal,
      ),
    ).rejects.toThrow();

    expect(fallbackCalled).toBe(false);
  });

  it('rethrows unexpected runtime errors without silently swallowing them when non-codec error occurs', async () => {
    let fallbackCalled = false;
    await expect(
      runWithHybridFallback(
        async () => {
          throw new Error('Disk quota exceeded');
        },
        async () => {
          fallbackCalled = true;
          return 'should-not-run';
        },
      ),
    ).rejects.toThrow('Disk quota exceeded');

    expect(fallbackCalled).toBe(false);
  });
});

describe('resolveTargetBitrate', () => {
  it('scales down accurately for 720p vs 1080p and balanced vs high quality', () => {
    const hdHigh = resolveTargetBitrate(1080, 1920, 30, 'high');
    const hdBalanced = resolveTargetBitrate(1080, 1920, 30, 'balanced');
    const p720High = resolveTargetBitrate(720, 1280, 30, 'high');

    expect(hdHigh).toBe(9_000_000);
    expect(hdBalanced).toBe(Math.round(9_000_000 * 0.72));
    expect(p720High).toBe(5_500_000);
    expect(p720High).toBeLessThan(hdHigh);
  });
});
