import { describe, expect, it } from 'vitest';
import {
  normalizeWhisperSegments,
  normalizeWhisperWords,
  splitLongSegment,
} from './asr-normalizer';

describe('asr-normalizer smart splitting', () => {
  it('splits a long continuous Whisper segment on Chinese punctuation with proportional timestamps', () => {
    const cues = splitLongSegment(
      {
        start: 16.04,
        end: 29.66,
        text: '未生育时,我的开口只如一厘米,经历过分娩后,它可能拉成一道浅浅的横纹,无论形态如何,我始终在此镇守。',
      },
      16,
      4000,
    );

    expect(cues.length).toBeGreaterThanOrEqual(3);
    expect(cues[0]?.startMs).toBe(16040);
    expect(cues[cues.length - 1]?.endMs).toBe(29660);
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i]!.startMs).toBe(cues[i - 1]!.endMs);
    }
    expect(cues.every((c) => c.zh.length <= 22)).toBe(true);
  });

  it('normalizes word-level timestamps into short CapCut-style cues on pauses and punctuation', () => {
    const cues = normalizeWhisperWords([
      { word: '我', start: 0.0, end: 0.2 },
      { word: '只', start: 0.2, end: 0.4 },
      { word: '做', start: 0.4, end: 0.6 },
      { word: '两', start: 0.6, end: 0.8 },
      { word: '件', start: 0.8, end: 1.0 },
      { word: '事。', start: 1.0, end: 1.3 },
      { word: '关门', start: 1.9, end: 2.3 },
      { word: '和', start: 2.3, end: 2.5 },
      { word: '开门', start: 2.5, end: 2.9 },
    ]);

    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      id: 1,
      startMs: 0,
      endMs: 1300,
      zh: '我只做两件事。',
    });
    expect(cues[1]).toMatchObject({
      id: 2,
      startMs: 1900,
      endMs: 2900,
      zh: '关门和开门',
    });
  });

  it('breaks word stream on maxChars even without punctuation or pause', () => {
    const words = Array.from({ length: 20 }, (_, i) => ({
      word: '字',
      start: i * 0.2,
      end: i * 0.2 + 0.2,
    }));

    const cues = normalizeWhisperWords(words, { maxChars: 10, maxDurationMs: 10000 });
    expect(cues).toHaveLength(2);
    expect(cues[0]?.zh).toHaveLength(10);
    expect(cues[1]?.zh).toHaveLength(10);
  });

  it('automatically splits oversized segments inside normalizeWhisperSegments', () => {
    const longText =
      '平日里,我的分泌物粘稠如浆,像一道天然的防护墙,挡下细菌和病原体,不许它们上行,到了排卵期,激素轻轻一换。';
    const cues = normalizeWhisperSegments([{ start: 0, end: 18, text: longText }]);

    expect(cues.length).toBeGreaterThanOrEqual(4);
    expect(cues[0]?.id).toBe(1);
    expect(cues[cues.length - 1]?.id).toBe(cues.length);
    expect(cues[cues.length - 1]?.endMs).toBe(18000);
  });

  it('clamps minor Whisper word-timestamp overlaps so adjacent cues never overlap', () => {
    const cues = normalizeWhisperWords([
      { word: '你好。', start: 14.48, end: 16.2 },
      { word: '我们走', start: 16.18, end: 19.1 },
    ]);

    expect(cues).toHaveLength(2);
    expect(cues[0]!.endMs).toBeLessThanOrEqual(cues[1]!.startMs);
    expect(cues[0]!.endMs).toBe(16180);
    expect(cues[1]!.startMs).toBe(16180);
  });
});
