import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type {
  GenAiInteractionRequest,
  GenAiInteractionsClient,
} from './gemini-translator.service';
import { InlineRewriteService } from './inline-rewrite.service';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

describe('InlineRewriteService', () => {
  it('returns 3 contextual rewrite options (shorter, natural, sino_vietnamese) without timestamps', async () => {
    let capturedRequest: GenAiInteractionRequest | undefined;
    const usedKeys: string[] = [];

    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          capturedRequest = req;
          return {
            output_text: JSON.stringify([
              { style: 'shorter', text: 'Sư tôn, cẩn thận!' },
              { style: 'natural', text: 'Sư tôn, người cẩn thận chút nhé!' },
              { style: 'sino_vietnamese', text: 'Sư tôn, xin hãy thận trọng!' },
            ]),
          };
        }),
      },
    };

    const service = new InlineRewriteService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      (apiKey) => {
        usedKeys.push(apiKey);
        return mockClient;
      },
    );

    const options = await service.rewriteLine({
      target: {
        id: 2,
        startTime: '00:00:05,000',
        endTime: '00:00:08,000',
        startMs: 5000,
        endMs: 8000,
        zh: '师尊，您小心啊！',
        vi: 'Sư tôn, ngài phải cẩn thận đó!',
      },
      previousCues: [
        {
          id: 1,
          startTime: '00:00:01,000',
          endTime: '00:00:04,000',
          startMs: 1000,
          endMs: 4000,
          zh: '前面有埋伏。',
          vi: 'Phía trước có mai phục.',
        },
      ],
      nextCues: [],
      preset: 'xianxia_costume',
      glossary: [{ source: '师尊', target: 'Sư tôn', category: 'title' }],
      apiKey: 'byok-rewrite-key',
      retryBaseDelayMs: 0,
    });

    expect(usedKeys).toEqual(['byok-rewrite-key']);
    expect(options).toHaveLength(3);
    expect(options.map((o) => o.style)).toEqual([
      'shorter',
      'natural',
      'sino_vietnamese',
    ]);
    expect(capturedRequest?.store).toBe(false);
    expect(capturedRequest?.input).not.toContain('-->');
    expect(capturedRequest?.input).not.toContain('00:00:05,000');
    expect(capturedRequest?.system_instruction).toContain('Sư tôn');
  });

  it('throws when neither BYOK key nor env key is configured', async () => {
    const service = new InlineRewriteService(makeConfig({}));

    await expect(
      service.rewriteLine({
        target: {
          id: 1,
          startTime: '00:00:01,000',
          endTime: '00:00:02,000',
          startMs: 1000,
          endMs: 2000,
          zh: '你好',
          vi: 'Xin chào',
        },
        preset: 'modern_romance',
      }),
    ).rejects.toThrow(/api key/i);
  });
});
