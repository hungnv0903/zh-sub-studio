import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import {
  GeminiTranslatorService,
  type GenAiInteractionRequest,
  type GenAiInteractionsClient,
} from './gemini-translator.service';
import type { SubtitleCue } from './subtitle.types';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

function makeCues(count: number): SubtitleCue[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = idx + 1;
    const sec = String(idx % 60).padStart(2, '0');
    return {
      id,
      startTime: `00:00:${sec},000`,
      endTime: `00:00:${sec},800`,
      startMs: idx * 1000,
      endMs: idx * 1000 + 800,
      zh: `第${id}句：青云宗师尊来了`,
    };
  });
}

describe('GeminiTranslatorService', () => {
  it('sends only [{id, zh}] without timestamps, injects preset/glossary/pronouns, and uses sliding context', async () => {
    const capturedRequests: GenAiInteractionRequest[] = [];
    const createdKeys: string[] = [];

    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          capturedRequests.push(req);
          const parsed = JSON.parse(extractLinesJson(req.input)) as Array<{
            id: number;
            zh: string;
          }>;
          return {
            output_text: JSON.stringify(
              parsed.map((item) => ({ id: item.id, vi: `VI_${item.id}` })),
            ),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key', GEMINI_MODEL: 'gemini-helium' }),
      (apiKey) => {
        createdKeys.push(apiKey);
        return mockClient;
      },
    );

    const cues = makeCues(45);
    const result = await service.translateSubtitles(cues, {
      preset: 'xianxia_costume',
      glossary: [{ source: '青云宗', target: 'Thanh Vân Tông', category: 'location' }],
      pronounRules: [
        {
          speaker: 'Lâm Phàm',
          listener: 'Sư tôn',
          selfPronoun: 'đồ nhi',
          addressPronoun: 'sư tôn',
        },
      ],
      chunkSize: 40,
      contextSize: 5,
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
      apiKey: 'byok-user-key',
    });

    expect(createdKeys).toEqual(['byok-user-key']);
    expect(capturedRequests).toHaveLength(2);
    expect(result.chunkCount).toBe(2);
    expect(result.missingIds).toEqual([]);
    expect(result.model).toBe('gemini-helium');

    // Timestamp isolation check
    for (const req of capturedRequests) {
      expect(req.input).not.toContain('-->');
      expect(req.input).not.toContain('00:00:00,000');
      expect(req.store).toBe(false);
      expect(req.response_format.type).toBe('text');
      expect(req.response_format.mime_type).toBe('application/json');
      expect(req.system_instruction).toContain('Thanh Vân Tông');
      expect(req.system_instruction).toContain('đồ nhi');
      expect(req.system_instruction).toContain('Hán Việt');
    }

    // Second chunk carries 5 preceding translated lines (ids 36..40) as read-only context
    expect(capturedRequests[1]?.input).toContain('"id":36');
    expect(capturedRequests[1]?.input).toContain('VI_40');

    // Original timestamps preserved verbatim
    expect(result.cues[0]).toMatchObject({
      id: 1,
      startTime: '00:00:00,000',
      endTime: '00:00:00,800',
      vi: 'VI_1',
    });
    expect(result.cues[44]?.vi).toBe('VI_45');
  });

  it('retries only missing IDs when the model omits lines', async () => {
    let callCount = 0;
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          callCount++;
          const lines = JSON.parse(extractLinesJson(req.input)) as Array<{
            id: number;
            zh: string;
          }>;
          if (callCount === 1) {
            return {
              output_text: JSON.stringify(
                lines.filter((l) => l.id !== 2).map((l) => ({ id: l.id, vi: `OK_${l.id}` })),
              ),
            };
          }
          expect(lines.map((l) => l.id)).toEqual([2]);
          return {
            output_text: JSON.stringify([{ id: 2, vi: 'RECOVERED_2' }]),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => mockClient,
    );

    const result = await service.translateSubtitles(makeCues(3), {
      preset: 'modern_romance',
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
    });

    expect(callCount).toBe(2);
    expect(result.missingIds).toEqual([]);
    expect(result.cues.map((c) => c.vi)).toEqual(['OK_1', 'RECOVERED_2', 'OK_3']);
  });

  it('retries HTTP 429 and 503 with backoff before succeeding', async () => {
    let attempts = 0;
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async () => {
          attempts++;
          if (attempts === 1) {
            throw Object.assign(new Error('Too Many Requests'), { status: 429 });
          }
          if (attempts === 2) {
            throw Object.assign(new Error('Service Unavailable'), { status: 503 });
          }
          return {
            output_text: JSON.stringify([{ id: 1, vi: 'Thành công' }]),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => mockClient,
    );

    const result = await service.translateSubtitles(makeCues(1), {
      preset: 'douyin_entertainment',
      maxRetries: 3,
      retryBaseDelayMs: 0,
      rateLimitMs: 0,
    });

    expect(attempts).toBe(3);
    expect(result.cues[0]?.vi).toBe('Thành công');
  });

  it('throws a clear error when neither BYOK nor GEMINI_API_KEY is configured', async () => {
    const service = new GeminiTranslatorService(makeConfig({}));

    await expect(
      service.translateSubtitles(makeCues(1), { preset: 'documentary_tech' }),
    ).rejects.toThrow(/api key/i);
  });

  it('builds natural American English (en-US) instructions when targetLanguage is en-US', async () => {
    let capturedInstruction = '';
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          capturedInstruction = req.system_instruction;
          return {
            output_text: JSON.stringify([{ id: 1, vi: 'Master has arrived!' }]),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => mockClient,
    );

    const result = await service.translateSubtitles(makeCues(1), {
      preset: 'douyin_entertainment',
      sourceLanguage: 'zh',
      targetLanguage: 'en-US',
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
    });

    expect(capturedInstruction).toMatch(/American English|en-US/i);
    expect(result.cues[0]?.vi).toBe('Master has arrived!');
  });

  it('sets American English description in JSON schema when targetLanguage is en-US', async () => {
    let capturedSchema: Record<string, unknown> | undefined;
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          capturedSchema = req.response_format.schema;
          return {
            output_text: JSON.stringify([{ id: 1, vi: 'New year, new beginnings!' }]),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => mockClient,
    );

    await service.translateSubtitles(makeCues(1), {
      preset: 'douyin_entertainment',
      sourceLanguage: 'zh',
      targetLanguage: 'en-US',
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
    });

    const schemaJson = JSON.stringify(capturedSchema);
    expect(schemaJson).toMatch(/American English|en-US/i);
    expect(schemaJson).not.toMatch(/Vietnamese/i);
  });

  it('falls back immediately to gemini-3.5-flash-lite / gemini-3.1-flash-lite on daily 429 quota exhaustion and stays on the healthy model', async () => {
    const calledModels: string[] = [];
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          calledModels.push(req.model);
          if (req.model === 'gemini-helium') {
            const err = new Error(
              '429 Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier). Please retry in 17h27m52s.',
            ) as Error & { status?: number };
            err.status = 429;
            throw err;
          }
          const lines = JSON.parse(extractLinesJson(req.input)) as Array<{
            id: number;
            zh: string;
          }>;
          return {
            output_text: JSON.stringify(
              lines.map((l) => ({ id: l.id, vi: `EN_${l.id}` })),
            ),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key', GEMINI_MODEL: 'gemini-helium' }),
      () => mockClient,
    );

    const chunkSnapshots: number[] = [];
    const result = await service.translateSubtitles(makeCues(45), {
      preset: 'douyin_entertainment',
      sourceLanguage: 'zh',
      targetLanguage: 'en-US',
      chunkSize: 40,
      rateLimitMs: 0,
      retryBaseDelayMs: 5000, // Should NOT sleep because daily 429 fails fast!
      maxRetries: 3,
      onChunkTranslated: ({ completedChunks }) => {
        chunkSnapshots.push(completedChunks);
      },
    });

    // Chunk 1 hits gemini-helium (429 daily -> instant fail-fast, NO retries), falls back to gemini-3.5-flash-lite.
    // Chunk 2 goes directly to gemini-3.5-flash-lite without hitting gemini-helium again!
    expect(calledModels).toEqual([
      'gemini-helium',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]);
    expect(result.model).toBe('gemini-3.5-flash-lite');
    expect(result.cues[0]?.vi).toBe('EN_1');
    expect(result.cues[44]?.vi).toBe('EN_45');
    expect(chunkSnapshots).toEqual([1, 2]);
  });

  it('parses fenced JSON responses and numeric string IDs cleanly', async () => {
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async () => ({
          output_text: '```json\n[{"id":"1","vi":"Ice fishing time!"}]\n```',
        })),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => mockClient,
    );

    const result = await service.translateSubtitles(makeCues(1), {
      preset: 'douyin_entertainment',
      targetLanguage: 'en-US',
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
    });

    expect(result.cues[0]?.vi).toBe('Ice fishing time!');
  });

  it('rejects a shifted batch when model collapses lines (missing contiguous tail) and re-translates cleanly in smaller sub-chunks', async () => {
    const batchSizesSeen: number[] = [];
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          const lines = JSON.parse(extractLinesJson(req.input)) as Array<{
            id: number;
            zh: string;
          }>;
          batchSizesSeen.push(lines.length);
          // Simulate gemini-3.5-flash-lite merging cues on a big 20-line chunk -> returns shifted ids 1..15, omitting 16..20!
          if (lines.length === 20) {
            return {
              output_text: JSON.stringify(
                lines.slice(0, 15).map((l, idx) => ({
                  id: l.id,
                  vi: `CORRUPTED_SHIFTED_${idx + 2}`,
                })),
              ),
            };
          }
          // Smaller 10-line sub-chunks translate cleanly 1-to-1
          return {
            output_text: JSON.stringify(
              lines.map((l) => ({ id: l.id, vi: `ACCURATE_${l.id}` })),
            ),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => mockClient,
    );

    const result = await service.translateSubtitles(makeCues(20), {
      preset: 'xianxia_costume',
      chunkSize: 20,
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
    });

    expect(batchSizesSeen).toEqual([20, 10, 10]);
    expect(result.missingIds).toEqual([]);
    // ZERO shifted translations should survive in the final result!
    for (let i = 0; i < 20; i++) {
      expect(result.cues[i]?.vi).toBe(`ACCURATE_${i + 1}`);
    }
  });

  it('injects videoTitle context, ASR homophone correction, no-omission rule, and low thinking_level to avoid gemini-helium timeouts', async () => {
    let capturedReq: GenAiInteractionRequest | undefined;
    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          capturedReq = req;
          return {
            output_text: JSON.stringify([{ id: 1, vi: 'Bật Mã Ôn, sao còn chưa chịu trói?' }]),
          };
        }),
      },
    };

    const service = new GeminiTranslatorService(
      makeConfig({ GEMINI_API_KEY: 'env-key', GEMINI_MODEL: 'gemini-helium' }),
      () => mockClient,
    );

    await service.translateSubtitles(makeCues(1), {
      preset: 'xianxia_costume',
      sourceLanguage: 'zh',
      targetLanguage: 'vi',
      videoTitle: '大闹天宫 EP 01',
      sourceFormat: 'asr',
      rateLimitMs: 0,
      retryBaseDelayMs: 0,
    });

    expect(capturedReq).toBeDefined();
    expect(capturedReq!.system_instruction).toContain('大闹天宫 EP 01');
    expect(capturedReq!.system_instruction).toMatch(/đồng âm|ASR/i);
    expect(capturedReq!.system_instruction).toMatch(/KHÔNG cắt bỏ|BẢO TOÀN 100%/i);
    expect(capturedReq!.generation_config?.thinking_level).toBe('low');
  });
});

function extractLinesJson(input: string): string {
  const marker = 'LINES_TO_TRANSLATE:';
  const idx = input.indexOf(marker);
  if (idx === -1) {
    throw new Error(`Missing marker in prompt:\n${input}`);
  }
  return input.slice(idx + marker.length).trim();
}
