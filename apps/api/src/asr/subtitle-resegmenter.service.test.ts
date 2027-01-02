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

  it('NEVER lets a single resegmented cue bridge across a >= 650ms silence pause', () => {
    const words = [
      { word: '好的', start: 10.0, end: 10.6 },
      // 8 seconds of dead silence!
      { word: '咱们', start: 18.6, end: 19.1 },
      { word: '走吧', start: 19.1, end: 19.7 },
    ];
    const timeline = buildCharTimelineFromWords(words);

    // Even if AI foolishly merges both utterances into one sentence:
    const aligned = alignSentencesToCharTimeline(['好的，咱们走吧！'], timeline);
    expect(aligned).not.toBeNull();
    expect(aligned).toHaveLength(2);
    expect(aligned![0]).toMatchObject({
      startMs: 10000,
      endMs: 10600,
    });
    expect(aligned![1]).toMatchObject({
      startMs: 18600,
      endMs: 19700,
    });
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

  it('keeps short isolated utterances untouched and batches separate utterances without merging across silence gaps', async () => {
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req) => {
          // Should NOT merge the 8-second silence gap between utterance 1 and utterance 2
          const parsed = JSON.parse(req.input) as {
            utterances?: Array<{ id: number; text: string }>;
          };
          if (Array.isArray(parsed.utterances)) {
            return {
              output_text: JSON.stringify({
                results: parsed.utterances.map((u) => ({
                  id: u.id,
                  sentences: [u.text.slice(0, 12) + '，', u.text.slice(12) + '。'],
                })),
              }),
            };
          }
          return { output_text: JSON.stringify({ sentences: [req.input] }) };
        }),
      },
    };

    const service = new SubtitleResegmenterService(
      makeConfig({ GEMINI_API_KEY: 'test-key' }),
      () => mockClient,
    );

    const words = [
      // Short isolated utterance (4 chars, ends at 1.0s) -> should stay untouched!
      { word: '大家好啊', start: 0.2, end: 1.0 },
      // 7-second silence gap -> then long run-on utterance (22 chars)
      { word: '今天零下十五度我们去河边破冰钓鱼看看能不能钓到大鱼', start: 8.0, end: 12.0 },
    ];
    const cues: SubtitleCue[] = [
      {
        id: 1,
        startTime: '00:00:00,200',
        endTime: '00:00:01,000',
        startMs: 200,
        endMs: 1000,
        zh: '大家好啊',
      },
      {
        id: 2,
        startTime: '00:00:08,000',
        endTime: '00:00:12,000',
        startMs: 8000,
        endMs: 12000,
        zh: '今天零下十五度我们去河边破冰钓鱼看看能不能钓到大鱼',
      },
    ];

    const result = await service.resegment({
      cues,
      words,
      sourceLanguage: 'zh',
    });

    expect(result.applied).toBe(true);
    // Cue 1 keeps exact Whisper timing (200..1000), never merged with 8000ms utterance!
    expect(result.cues[0]).toMatchObject({
      startMs: 200,
      endMs: 1000,
      zh: '大家好啊',
    });
    // Cue 2 starts strictly at 8000ms (never pulled early to 200ms!)
    expect(result.cues[1]!.startMs).toBe(8000);
    expect(result.cues[result.cues.length - 1]!.endMs).toBe(12000);
  });

  it('batches many silence-separated cue blocks (> 8) into 1-2 utterance-id requests instead of tripping 15 RPM Free Tier', async () => {
    const createMock = vi.fn(async (req: { input: string }) => {
      const parsed = JSON.parse(req.input) as {
        utterances?: Array<{ id: number; text: string }>;
      };
      if (Array.isArray(parsed.utterances)) {
        return {
          output_text: JSON.stringify({
            results: parsed.utterances.map((u) => ({
              id: u.id,
              sentences: [u.text.slice(0, 12) + '，', u.text.slice(12) + '。'],
            })),
          }),
        };
      }
      return { output_text: JSON.stringify({ sentences: [`${req.input}。`] }) };
    });

    const service = new SubtitleResegmenterService(
      makeConfig({ GEMINI_API_KEY: 'test-key' }),
      () => ({ interactions: { create: createMock } }),
    );

    // 20 cues separated by 5-second silence gaps (simulating a real 7-min movie with 20+ gaps, NO words)
    const cues: SubtitleCue[] = Array.from({ length: 20 }, (_, idx) => ({
      id: idx + 1,
      startTime: '00:00:00,000',
      endTime: '00:00:03,000',
      startMs: idx * 8000,
      endMs: idx * 8000 + 3000,
      zh: `第${String(idx + 1).padStart(2, '0')}段台词今天十万天兵天将围住了花果山`,
    }));

    const result = await service.resegment({
      cues,
      sourceLanguage: 'zh',
      concurrency: 3,
    });

    expect(result.applied).toBe(true);
    // Must pack all 20 silence-separated utterances into 1-2 JSON batch calls (NOT 20 calls!)
    expect(createMock.mock.calls.length).toBeLessThanOrEqual(2);
    // Must preserve all 20 utterances without losing any cue or merging across 5s silence gaps
    expect(result.cues.length).toBeGreaterThanOrEqual(20);
    expect(result.cues[0]!.startMs).toBe(0);
    expect(result.cues[result.cues.length - 1]!.endMs).toBe(19 * 8000 + 3000);
  });
});
