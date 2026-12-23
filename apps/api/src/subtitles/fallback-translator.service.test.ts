import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { FallbackTranslatorService } from './fallback-translator.service';
import type { SubtitleCue } from './subtitle.types';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

const SAMPLE_CUES: SubtitleCue[] = [
  {
    id: 1,
    startTime: '00:00:01,000',
    endTime: '00:00:03,000',
    startMs: 1000,
    endMs: 3000,
    zh: '师尊，您回来了！',
  },
  {
    id: 2,
    startTime: '00:00:03,500',
    endTime: '00:00:05,500',
    startMs: 3500,
    endMs: 5500,
    zh: '嗯，准备出发吧。',
  },
];

describe('FallbackTranslatorService', () => {
  it('calls OpenRouter OpenAI-compatible endpoint without timestamps and parses JSON output', async () => {
    let capturedUrl = '';
    let capturedAuth = '';
    let capturedBody = '';

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization') ?? '';
      capturedBody = String(init?.body ?? '');

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { id: 1, vi: 'Sư tôn, người về rồi!' },
                  { id: 2, vi: 'Ừ, chuẩn bị lên đường thôi.' },
                ]),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const service = new FallbackTranslatorService(
      makeConfig({ OPENROUTER_API_KEY: 'env-openrouter-key' }),
      mockFetch as unknown as typeof fetch,
    );

    const result = await service.translateWithOpenRouter(SAMPLE_CUES, {
      preset: 'xianxia_costume',
      apiKey: 'byok-or-key',
    });

    expect(capturedUrl).toContain('openrouter.ai/api/v1/chat/completions');
    expect(capturedAuth).toBe('Bearer byok-or-key');
    expect(capturedBody).not.toContain('-->');
    expect(capturedBody).not.toContain('00:00:01,000');
    expect(result.provider).toBe('openrouter');
    expect(result.cues.map((c) => c.vi)).toEqual([
      'Sư tôn, người về rồi!',
      'Ừ, chuẩn bị lên đường thôi.',
    ]);
  });

  it('strips markdown code fences if a free open-weight model wraps JSON output', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '```json\n[{"id":1,"vi":"Sư tôn về rồi!"},{"id":2,"vi":"Chuẩn bị đi thôi."}]\n```',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const service = new FallbackTranslatorService(
      makeConfig({ OPENROUTER_API_KEY: 'env-or-key' }),
      mockFetch as unknown as typeof fetch,
    );

    const result = await service.translateWithOpenRouter(SAMPLE_CUES, {
      preset: 'douyin_entertainment',
    });

    expect(result.missingIds).toEqual([]);
    expect(result.cues[0]?.vi).toBe('Sư tôn về rồi!');
  });

  it('reports canFallback correctly based on configured keys', () => {
    const empty = new FallbackTranslatorService(makeConfig({}));
    expect(empty.hasAvailableFallback()).toBe(false);

    const configured = new FallbackTranslatorService(
      makeConfig({ OPENROUTER_API_KEY: 'sk-or-test' }),
    );
    expect(configured.hasAvailableFallback()).toBe(true);
  });
});
