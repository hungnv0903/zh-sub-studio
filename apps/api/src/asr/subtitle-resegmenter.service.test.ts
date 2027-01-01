import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { GenAiInteractionsClient } from '../subtitles/gemini-translator.service';
import type { SubtitleCue } from '../subtitles/subtitle.types';
import {
  alignSentencesToCharTimeline,
  buildCharTimelineFromCues,
  buildCharTimelineFromWords,
  SubtitleResegmenterService,
} from './subtitle-resegmenter.service';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

describe('alignSentencesToCharTimeline', () => {
  it('aligns AI-resegmented Chinese sentences with added punctuation back to exact word-level timestamps', () => {
    const words = [
      { word: '怎么样', start: 0.0, end: 0.6 },
      { word: '抓一个小时', start: 0.6, end: 1.6 },
      { word: '那山鱼给谁呢', start: 1.6, end: 2.8 },
      { word: '山鱼', start: 2.9, end: 3.3 },
      { word: '是我的', start: 3.3, end: 3.9 },
      { word: '我给你拿钱', start: 3.9, end: 4.9 },
      { word: '你拿好多钱', start: 5.0, end: 5.9 },
      { word: '你只敢', start: 6.0, end: 6.5 },
      { word: '说', start: 6.5, end: 6.8 },
      { word: '你只敢说', start: 6.9, end: 7.7 },
      { word: '我自己说', start: 7.8, end: 8.6 },
    ];
    const timeline = buildCharTimelineFromWords(words);
    const sentences = [
      '怎么样，抓一个小时，那山鱼给谁呢？',
      '山鱼是我的，我给你拿钱。',
      '你拿好多钱？',
      '你只敢说，你只敢说！',
      '我自己说。',
    ];

    const cues = alignSentencesToCharTimeline(sentences, timeline);
    expect(cues).not.toBeNull();
    expect(cues).toHaveLength(5);
    expect(cues![0]).toMatchObject({
      id: 1,
      startMs: 0,
      endMs: 2800,
      zh: '怎么样，抓一个小时，那山鱼给谁呢？',
    });
    expect(cues![1]).toMatchObject({
      id: 2,
      startMs: 2900,
      endMs: 4900,
      zh: '山鱼是我的，我给你拿钱。',
    });
    expect(cues![2]).toMatchObject({
      id: 3,
      startMs: 5000,
      endMs: 5900,
      zh: '你拿好多钱？',
    });
    expect(cues![3]).toMatchObject({
      id: 4,
      startMs: 6000,
      endMs: 7700,
      zh: '你只敢说，你只敢说！',
    });
    expect(cues![4]).toMatchObject({
      id: 5,
      startMs: 7800,
      endMs: 8600,
      zh: '我自己说。',
    });
  });

  it('interpolates character timeline cleanly from existing broken cues when word timestamps are absent', () => {
    const brokenCues: SubtitleCue[] = [
      {
        id: 1,
        startTime: '00:00:00,000',
        endTime: '00:00:03,200',
        startMs: 0,
        endMs: 3200,
        zh: '怎么样抓一个小时那山鱼给谁呢山鱼',
      },
      {
        id: 2,
        startTime: '00:00:03,200',
        endTime: '00:00:06,400',
        startMs: 3200,
        endMs: 6400,
        zh: '是我的我给你拿钱你拿好多钱你只敢',
      },
      {
        id: 3,
        startTime: '00:00:06,400',
        endTime: '00:00:08,400',
        startMs: 6400,
        endMs: 8400,
        zh: '说你只敢说我自己说',
      },
    ];

    const timeline = buildCharTimelineFromCues(brokenCues);
    const aligned = alignSentencesToCharTimeline(
      [
        '怎么样，抓一个小时，那山鱼给谁呢？',
        '山鱼是我的，我给你拿钱。',
        '你拿好多钱？',
        '你只敢说，你只敢说！',
        '我自己说。',
      ],
      timeline,
    );

    expect(aligned).not.toBeNull();
    expect(aligned).toHaveLength(5);
    expect(aligned![0]!.startMs).toBe(0);
    expect(aligned![0]!.endMs).toBeLessThan(3200);
    expect(aligned![1]!.startMs).toBeGreaterThanOrEqual(aligned![0]!.endMs);
    expect(aligned![4]!.endMs).toBe(8400);
  });

  it('returns null safely when AI hallucinates completely different text', () => {
    const timeline = buildCharTimelineFromWords([
      { word: '你好世界', start: 0, end: 1 },
    ]);
    const aligned = alignSentencesToCharTimeline(
      ['完全不同的胡说八道内容'],
      timeline,
    );
    expect(aligned).toBeNull();
  });
});

describe('SubtitleResegmenterService', () => {
  it('sends only plain text (zero timestamps) to Gemini and returns resegmented cues with aligned timestamps', async () => {
    let capturedInput = '';
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req) => {
          capturedInput = req.input;
          return {
            output_text: JSON.stringify({
              sentences: [
                '怎么样，抓一个小时，那山鱼给谁呢？',
                '山鱼是我的，我给你拿钱。',
                '你拿好多钱？',
                '你只敢说，你只敢说！',
                '我自己说。',
              ],
            }),
          };
        }),
      },
    };

    const service = new SubtitleResegmenterService(
      makeConfig({ GEMINI_API_KEY: 'test-key' }),
      () => mockClient,
    );

    const brokenCues: SubtitleCue[] = [
      {
        id: 1,
        startTime: '00:00:00,000',
        endTime: '00:00:03,200',
        startMs: 0,
        endMs: 3200,
        zh: '怎么样抓一个小时那山鱼给谁呢山鱼',
      },
      {
        id: 2,
        startTime: '00:00:03,200',
        endTime: '00:00:06,400',
        startMs: 3200,
        endMs: 6400,
        zh: '是我的我给你拿钱你拿好多钱你只敢',
      },
      {
        id: 3,
        startTime: '00:00:06,400',
        endTime: '00:00:08,400',
        startMs: 6400,
        endMs: 8400,
        zh: '说你只敢说我自己说',
      },
    ];

    const result = await service.resegment({
      cues: brokenCues,
      sourceLanguage: 'zh',
      retryBaseDelayMs: 0,
    });

    // Timestamp Isolation check: never send SRT timestamps in prompt
    expect(capturedInput).not.toMatch(/\d{2}:\d{2}:\d{2},\d{3}/);
    expect(result.applied).toBe(true);
    expect(result.cues).toHaveLength(5);
    expect(result.cues[0]?.zh).toBe('怎么样，抓一个小时，那山鱼给谁呢？');
    expect(result.cues[3]?.zh).toBe('你只敢说，你只敢说！');
  });

  it('falls back safely to original cues when Gemini throws or has no key', async () => {
    const service = new SubtitleResegmenterService(makeConfig({}));
    const original: SubtitleCue[] = [
      {
        id: 1,
        startTime: '00:00:00,000',
        endTime: '00:00:02,000',
        startMs: 0,
        endMs: 2000,
        zh: '测试内容',
      },
    ];

    const result = await service.resegment({
      cues: original,
      sourceLanguage: 'zh',
    });
    expect(result.applied).toBe(false);
    expect(result.cues).toEqual(original);
  });

  it('defaults to gemini-3.1-flash-lite with minimal thinking and disables SDK internal retries even when GEMINI_MODEL is gemini-helium', async () => {
    let capturedModel = '';
    let capturedThinking: string | undefined;
    let capturedOptions: Record<string, unknown> | undefined;

    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req, options?: Record<string, unknown>) => {
          capturedModel = req.model;
          capturedThinking = (
            req as unknown as { generation_config?: { thinking_level?: string } }
          ).generation_config?.thinking_level;
          capturedOptions = options;
          return {
            output_text: JSON.stringify({ sentences: ['你好，世界。'] }),
          };
        }),
      },
    };

    const service = new SubtitleResegmenterService(
      makeConfig({
        GEMINI_API_KEY: 'test-key',
        GEMINI_MODEL: 'gemini-helium',
      }),
      () => mockClient,
    );

    const cues: SubtitleCue[] = [
      {
        id: 1,
        startTime: '00:00:00,000',
        endTime: '00:00:02,000',
        startMs: 0,
        endMs: 2000,
        zh: '你好世界',
      },
    ];

    const result = await service.resegment({ cues, sourceLanguage: 'zh' });
    expect(result.applied).toBe(true);
    expect(capturedModel).toBe('gemini-3.1-flash-lite');
    expect(capturedThinking).toBe('minimal');
    expect(capturedOptions).toMatchObject({
      retries: { strategy: 'none' },
    });
    expect(typeof capturedOptions?.timeout_ms).toBe('number');
  });

  it('batches 900 Hanzi characters into a single block instead of slicing at 480 chars', async () => {
    const createMock = vi.fn(async (req: { input: string }) => ({
      output_text: JSON.stringify({ sentences: [req.input] }),
    }));

    const service = new SubtitleResegmenterService(
      makeConfig({ GEMINI_API_KEY: 'test-key' }),
      () => ({ interactions: { create: createMock } }),
    );

    // 30 cues × 30 Hanzi = 900 chars, contiguous timestamps (no >1.5s gap)
    const cues: SubtitleCue[] = Array.from({ length: 30 }, (_, idx) => ({
      id: idx + 1,
      startTime: '00:00:00,000',
      endTime: '00:00:01,000',
      startMs: idx * 1000,
      endMs: (idx + 1) * 1000,
      zh: '今天天气非常好我们去河边抓山鱼卖钱买排骨吃吧哈哈哈真开心啊',
    }));

    const result = await service.resegment({ cues, sourceLanguage: 'zh' });
    expect(result.applied).toBe(true);
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('trips the circuit breaker immediately on HTTP 429 so remaining blocks are never called', async () => {
    const createMock = vi.fn(async () => {
      const err = new Error('429 Rate limit exceeded') as Error & { status?: number };
      err.status = 429;
      throw err;
    });

    const service = new SubtitleResegmenterService(
      makeConfig({ GEMINI_API_KEY: 'test-key' }),
      () => ({ interactions: { create: createMock } }),
    );

    // 6 distinct blocks separated by 3-second silence gaps
    const cues: SubtitleCue[] = Array.from({ length: 6 }, (_, idx) => ({
      id: idx + 1,
      startTime: '00:00:00,000',
      endTime: '00:00:01,000',
      startMs: idx * 5000,
      endMs: idx * 5000 + 1000,
      zh: `第${idx + 1}段测试对话内容`,
    }));

    const result = await service.resegment({
      cues,
      sourceLanguage: 'zh',
      concurrency: 1,
      maxRetries: 0,
    });

    expect(result.applied).toBe(false);
    expect(result.cues).toEqual(cues);
    // Must stop immediately after the very first 429 instead of calling all 6 blocks
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('runs multiple blocks concurrently while preserving chronological cue order', async () => {
    let activeCalls = 0;
    let peakConcurrency = 0;

    const createMock = vi.fn(async (req: { input: string }) => {
      activeCalls++;
      peakConcurrency = Math.max(peakConcurrency, activeCalls);
      await new Promise((r) => setTimeout(r, 25));
      activeCalls--;
      return {
        output_text: JSON.stringify({ sentences: [`${req.input}。`] }),
      };
    });

    const service = new SubtitleResegmenterService(
      makeConfig({ GEMINI_API_KEY: 'test-key' }),
      () => ({ interactions: { create: createMock } }),
    );

    // 4 blocks separated by 3-second silence gaps
    const cues: SubtitleCue[] = Array.from({ length: 4 }, (_, idx) => ({
      id: idx + 1,
      startTime: '00:00:00,000',
      endTime: '00:00:01,000',
      startMs: idx * 5000,
      endMs: idx * 5000 + 1000,
      zh: `第${idx + 1}段对话内容`,
    }));

    const result = await service.resegment({
      cues,
      sourceLanguage: 'zh',
      concurrency: 3,
    });

    expect(result.applied).toBe(true);
    expect(peakConcurrency).toBeGreaterThanOrEqual(2);
    expect(result.cues.map((c) => c.zh)).toEqual([
      '第1段对话内容。',
      '第2段对话内容。',
      '第3段对话内容。',
      '第4段对话内容。',
    ]);
  });
});
