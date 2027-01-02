import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import {
  AsrService,
  type GroqTranscriptionClient,
  type GroqTranscriptionRequest,
} from './asr.service';
import { normalizeWhisperSegments } from './asr-normalizer';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

describe('asr-normalizer', () => {
  it('converts Whisper segments to SubtitleCue[] with exact timestamps and skips blanks', () => {
    const cues = normalizeWhisperSegments([
      { start: 0.25, end: 2.5, text: '  师尊，您回来了！ ' },
      { start: 2.6, end: 3.0, text: '   ' },
      { start: 62.125, end: 65.75, text: '我们出发吧。' },
    ]);

    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      id: 1,
      startTime: '00:00:00,250',
      endTime: '00:00:02,500',
      startMs: 250,
      endMs: 2500,
      zh: '师尊，您回来了！',
    });
    expect(cues[1]).toEqual({
      id: 2,
      startTime: '00:01:02,125',
      endTime: '00:01:05,750',
      startMs: 62125,
      endMs: 65750,
      zh: '我们出发吧。',
    });
  });

  it('guarantees endMs is strictly greater than startMs for zero-length segments', () => {
    const cues = normalizeWhisperSegments([{ start: 5.0, end: 4.5, text: '好' }]);

    expect(cues).toHaveLength(1);
    expect(cues[0]?.startMs).toBe(5000);
    expect(cues[0]?.endMs).toBe(5100);
  });
});

describe('AsrService', () => {
  it('transcribes compressed audio with Groq Whisper using BYOK key and returns SubtitleCue[]', async () => {
    const usedKeys: string[] = [];
    let capturedReq: GroqTranscriptionRequest | undefined;

    const mockClient: GroqTranscriptionClient = {
      audio: {
        transcriptions: {
          create: vi.fn(async (req: GroqTranscriptionRequest) => {
            capturedReq = req;
            return {
              segments: [
                { start: 0, end: 2.4, text: '大家好，欢迎来到我的频道。' },
                { start: 2.6, end: 5.2, text: '今天我们来聊这部电影。' },
              ],
            };
          }),
        },
      },
    };

    const service = new AsrService(
      makeConfig({
        GROQ_API_KEY: 'env-groq-key',
        GROQ_WHISPER_MODEL: 'whisper-large-v3-turbo',
      }),
      (apiKey) => {
        usedKeys.push(apiKey);
        return mockClient;
      },
    );

    const result = await service.transcribeAudio({
      buffer: Buffer.from('fake-mp3-bytes'),
      filename: 'audio.mp3',
      mimeType: 'audio/mpeg',
      apiKey: 'byok-groq-key',
      retryBaseDelayMs: 0,
    });

    expect(usedKeys).toEqual(['byok-groq-key']);
    expect(capturedReq?.model).toBe('whisper-large-v3-turbo');
    expect(capturedReq?.language).toBe('zh');
    expect(capturedReq?.prompt).toContain('简体中文');
    expect(capturedReq?.response_format).toBe('verbose_json');
    expect(result.provider).toBe('groq');
    expect(result.cues).toHaveLength(2);
    expect(result.cues[0]?.zh).toBe('大家好，欢迎来到我的频道。');
  });

  it('supports Vietnamese, English, and auto-detect language options for Whisper ASR', async () => {
    const capturedRequests: GroqTranscriptionRequest[] = [];
    const mockClient: GroqTranscriptionClient = {
      audio: {
        transcriptions: {
          create: vi.fn(async (req: GroqTranscriptionRequest) => {
            capturedRequests.push(req);
            return {
              segments: [{ start: 0, end: 2, text: 'Hello everyone!' }],
            };
          }),
        },
      },
    };

    const service = new AsrService(
      makeConfig({ GROQ_API_KEY: 'env-key' }),
      () => mockClient,
    );

    await service.transcribeAudio({
      buffer: Buffer.from('mp3'),
      filename: 'vn.mp3',
      mimeType: 'audio/mpeg',
      language: 'vi',
      retryBaseDelayMs: 0,
    });
    await service.transcribeAudio({
      buffer: Buffer.from('mp3'),
      filename: 'auto.mp3',
      mimeType: 'audio/mpeg',
      language: 'auto',
      retryBaseDelayMs: 0,
    });

    expect(capturedRequests[0]?.language).toBe('vi');
    expect(capturedRequests[0]?.prompt).toMatch(/tiếng Việt/i);
    expect(capturedRequests[1]?.language).toBeUndefined();
    expect(capturedRequests[1]?.prompt).toBeUndefined();
  });

  it('rejects raw video uploads explicitly to enforce audio-only ASR constraint', async () => {
    const service = new AsrService(makeConfig({ GROQ_API_KEY: 'env-key' }));

    await expect(
      service.transcribeAudio({
        buffer: Buffer.from('mp4'),
        filename: 'movie.mp4',
        mimeType: 'video/mp4',
      }),
    ).rejects.toThrow(/audio/i);
  });

  it('retries HTTP 429 from Groq with exponential backoff', async () => {
    let attempts = 0;
    const mockClient: GroqTranscriptionClient = {
      audio: {
        transcriptions: {
          create: vi.fn(async () => {
            attempts++;
            if (attempts === 1) {
              throw Object.assign(new Error('Rate limit'), { status: 429 });
            }
            return {
              segments: [{ start: 0, end: 1.5, text: '测试成功' }],
            };
          }),
        },
      },
    };

    const service = new AsrService(
      makeConfig({ GROQ_API_KEY: 'env-key' }),
      () => mockClient,
    );

    const result = await service.transcribeAudio({
      buffer: Buffer.from('audio'),
      filename: 'audio.mp3',
      mimeType: 'audio/mpeg',
      maxRetries: 2,
      retryBaseDelayMs: 0,
    });

    expect(attempts).toBe(2);
    expect(result.cues[0]?.zh).toBe('测试成功');
  });

  it('throws clear error when neither BYOK Groq key nor GROQ_API_KEY is configured', async () => {
    const service = new AsrService(makeConfig({}));

    await expect(
      service.transcribeAudio({
        buffer: Buffer.from('audio'),
        filename: 'audio.mp3',
        mimeType: 'audio/mpeg',
      }),
    ).rejects.toThrow(/groq api key/i);
  });

  it('uses full whisper-large-v3 model when engine is accurate and reconciles missing intro segments', async () => {
    let capturedReq: GroqTranscriptionRequest | undefined;
    const mockClient: GroqTranscriptionClient = {
      audio: {
        transcriptions: {
          create: vi.fn(async (req: GroqTranscriptionRequest) => {
            capturedReq = req;
            return {
              words: [
                { word: '咱们', start: 16.0, end: 16.6 },
                { word: '出发。', start: 16.6, end: 17.4 },
              ],
              segments: [
                { start: 0.8, end: 5.0, text: '欢迎来到冬季露营。' },
                { start: 16.0, end: 17.4, text: '咱们出发。' },
              ],
            };
          }),
        },
      },
    };

    const service = new AsrService(
      makeConfig({
        GROQ_API_KEY: 'env-key',
        GROQ_WHISPER_MODEL: 'whisper-large-v3-turbo',
      }),
      () => mockClient,
    );

    const result = await service.transcribeAudio({
      buffer: Buffer.from('intro-audio'),
      filename: 'intro.mp3',
      mimeType: 'audio/mpeg',
      engine: 'accurate',
      retryBaseDelayMs: 0,
    });

    expect(capturedReq?.model).toBe('whisper-large-v3');
    expect(result.model).toBe('whisper-large-v3');
    expect(result.cues.length).toBeGreaterThanOrEqual(2);
    expect(result.cues[0]?.startMs).toBe(800);
    expect(result.cues[0]?.zh).toContain('欢迎来到冬季露营');
    // Must still forward complete reconciled words so resegmenter uses fast utterance batching
    expect(result.words).toBeDefined();
    expect(result.words!.length).toBeGreaterThanOrEqual(3);
    expect(result.words![0]?.start).toBeCloseTo(0.8, 1);
  });
});
