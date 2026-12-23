import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type {
  GenAiInteractionRequest,
  GenAiInteractionsClient,
} from './gemini-translator.service';
import { GlossaryExtractorService } from './glossary-extractor.service';
import type { SubtitleCue } from './subtitle.types';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

describe('GlossaryExtractorService', () => {
  it('extracts deduplicated glossary entries capped at maxEntries without timestamps', async () => {
    let capturedRequest: GenAiInteractionRequest | undefined;
    const usedKeys: string[] = [];

    const mockClient: GenAiInteractionsClient = {
      interactions: {
        create: vi.fn(async (req: GenAiInteractionRequest) => {
          capturedRequest = req;
          return {
            output_text: JSON.stringify([
              { source: '林凡', target: 'Lâm Phàm', category: 'character' },
              { source: '林凡', target: 'Lâm Phàm', category: 'character' },
              { source: '青云宗', target: 'Thanh Vân Tông', category: 'location' },
              { source: '师尊', target: 'Sư tôn', category: 'title' },
              { source: '金丹期', target: 'Kim Đan Kỳ', category: 'term' },
            ]),
          };
        }),
      },
    };

    const service = new GlossaryExtractorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      (apiKey) => {
        usedKeys.push(apiKey);
        return mockClient;
      },
    );

    const cues: SubtitleCue[] = [
      {
        id: 1,
        startTime: '00:00:01,000',
        endTime: '00:00:03,000',
        startMs: 1000,
        endMs: 3000,
        zh: '林凡拜见青云宗师尊，即将突破金丹期。',
      },
    ];

    const entries = await service.extractGlossary(cues, {
      preset: 'xianxia_costume',
      maxEntries: 3,
      apiKey: 'user-byok-key',
      retryBaseDelayMs: 0,
    });

    expect(usedKeys).toEqual(['user-byok-key']);
    expect(capturedRequest?.store).toBe(false);
    expect(capturedRequest?.input).not.toContain('-->');
    expect(capturedRequest?.input).not.toContain('00:00:01,000');
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.source)).toEqual(['林凡', '青云宗', '师尊']);
  });

  it('returns empty array without calling AI when cues have no text', async () => {
    const createFn = vi.fn();
    const service = new GlossaryExtractorService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      () => ({ interactions: { create: createFn } }),
    );

    const entries = await service.extractGlossary([]);

    expect(entries).toEqual([]);
    expect(createFn).not.toHaveBeenCalled();
  });
});
