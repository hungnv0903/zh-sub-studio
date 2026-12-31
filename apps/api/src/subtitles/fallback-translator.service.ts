import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildTranslationChunks,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CONTEXT_SIZE,
  getContextSlice,
  mergeChunkTranslations,
} from './chunk-planner';
import { withExponentialBackoff } from './retry';
import type {
  SubtitleCue,
  TranslatedOutputItem,
  TranslationOptions,
  TranslationResult,
} from './subtitle.types';
import { TRANSLATION_PRESETS } from './translation-presets';

export const DEFAULT_OPENROUTER_MODEL = 'qwen/qwen3-235b-a22b:free';
export const OPENROUTER_FETCH_FN = Symbol('OPENROUTER_FETCH_FN');

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export interface FallbackTranslationResult extends TranslationResult {
  provider: 'openrouter';
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function parseJsonArray(raw: string): TranslatedOutputItem[] {
  const cleaned = stripJsonCodeFence(raw);
  const parsed: unknown = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) {
    throw new Error('Fallback provider did not return a JSON array.');
  }

  const out: TranslatedOutputItem[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'number' && typeof rec.vi === 'string') {
      out.push({ id: rec.id, vi: rec.vi });
    }
  }
  return out;
}

@Injectable()
export class FallbackTranslatorService {
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(OPENROUTER_FETCH_FN) fetchFn?: typeof fetch,
  ) {
    this.fetchFn = fetchFn ?? fetch;
  }

  hasAvailableFallback(overrideApiKey?: string): boolean {
    return Boolean(
      overrideApiKey?.trim() ||
        this.configService.get<string>('OPENROUTER_API_KEY')?.trim(),
    );
  }

  async translateWithOpenRouter(
    cues: SubtitleCue[],
    options: TranslationOptions,
  ): Promise<FallbackTranslationResult> {
    const model =
      this.configService.get<string>('OPENROUTER_MODEL')?.trim() ||
      DEFAULT_OPENROUTER_MODEL;

    if (cues.length === 0) {
      return {
        cues: [],
        missingIds: [],
        chunkCount: 0,
        model,
        provider: 'openrouter',
      };
    }

    const apiKey =
      options.apiKey?.trim() ||
      this.configService.get<string>('OPENROUTER_API_KEY')?.trim();

    if (!apiKey) {
      throw new Error(
        'Missing OpenRouter API key. Set OPENROUTER_API_KEY for fallback translation.',
      );
    }

    const preset = TRANSLATION_PRESETS[options.preset];
    const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
    const contextSize = options.contextSize ?? DEFAULT_CONTEXT_SIZE;
    const chunks = buildTranslationChunks(cues, chunkSize);
    const translatedMap = new Map<number, string>();
    const missingIds: number[] = [];

    const glossaryText = (options.glossary ?? [])
      .map((g) => `- ${g.source} => ${g.target}`)
      .join('\n');
    const pronounText = (options.pronounRules ?? [])
      .map(
        (r) =>
          `- ${r.speaker} -> ${r.listener}: tự xưng "${r.selfPronoun}", gọi "${r.addressPronoun}"`,
      )
      .join('\n');

    const isEnUs = options.targetLanguage === 'en-US';
    const systemPrompt = isEnUs
      ? [
          `You are a professional subtitle translator into natural American English (en-US). Genre: ${preset.enUsLabel}.`,
          preset.enUsGuidance,
          'Return ONLY a valid JSON array matching [{"id": number, "vi": string}]. No extra commentary.',
          'Preserve every exact id, put the American English translation in "vi", leave ZERO Hanzi characters.',
          glossaryText ? `GLOSSARY:\n${glossaryText}` : '',
          pronounText ? `ADDRESS RULES:\n${pronounText}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `Bạn là biên dịch viên phụ đề Trung -> Việt. Thể loại: ${preset.label}.`,
          preset.systemGuidance,
          'CHỈ trả về JSON array hợp lệ dạng [{"id": number, "vi": string}]. Không giải thích thêm.',
          'Giữ nguyên chính xác từng id, không sót chữ Hán.',
          glossaryText ? `TỪ ĐIỂN:\n${glossaryText}` : '',
          pronounText ? `XƯNG HÔ:\n${pronounText}` : '',
        ]
          .filter(Boolean)
          .join('\n');

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (!chunk) continue;

      const context = getContextSlice(cues, i * chunkSize, contextSize, translatedMap);
      const userPrompt = [
        context.length > 0 ? `READ_ONLY_CONTEXT:\n${JSON.stringify(context)}` : '',
        `LINES_TO_TRANSLATE:\n${JSON.stringify(chunk.items)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const data = await withExponentialBackoff(
        async () => {
          const response = await this.fetchFn(OPENROUTER_ENDPOINT, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
              'X-Title': 'BuSub',
            },
            body: JSON.stringify({
              model,
              temperature: 0.3,
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
            }),
          });

          if (!response.ok) {
            throw Object.assign(
              new Error(`OpenRouter HTTP ${response.status}`),
              { status: response.status },
            );
          }

          return (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
        },
        {
          maxRetries: options.maxRetries ?? 2,
          baseDelayMs: options.retryBaseDelayMs ?? 10_000,
        },
      );

      const content = data.choices?.[0]?.message?.content ?? '';
      const outputs = parseJsonArray(content);
      const merged = mergeChunkTranslations(chunk.items, outputs);

      for (const [id, vi] of merged.translated.entries()) {
        translatedMap.set(id, vi);
      }
      if (merged.missingIds.length > 0) {
        missingIds.push(...merged.missingIds);
      }

      options.onChunkProgress?.(i + 1, chunks.length);
    }

    const mergedCues: SubtitleCue[] = cues.map((cue) => {
      const vi = translatedMap.get(cue.id);
      const plain: SubtitleCue = {
        id: cue.id,
        startTime: cue.startTime,
        endTime: cue.endTime,
        startMs: cue.startMs,
        endMs: cue.endMs,
        zh: cue.zh,
      };
      if (vi !== undefined) {
        plain.vi = vi;
      } else if (cue.vi !== undefined) {
        plain.vi = cue.vi;
      }
      return plain;
    });

    return {
      cues: mergedCues,
      missingIds,
      chunkCount: chunks.length,
      model,
      provider: 'openrouter',
    };
  }
}
