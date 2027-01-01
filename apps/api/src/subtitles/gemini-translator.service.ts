import { GoogleGenAI } from '@google/genai';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildTranslationChunks,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CONTEXT_SIZE,
  getContextSlice,
  mergeChunkTranslations,
} from './chunk-planner';
import {
  isFallbackEligibleGenAiError,
  withExponentialBackoff,
} from './retry';
import type {
  GlossaryEntry,
  PronounRule,
  SourceLanguage,
  SubtitleCue,
  TargetLanguage,
  TranslatedOutputItem,
  TranslationContextItem,
  TranslationOptions,
  TranslationPresetId,
  TranslationPromptItem,
  TranslationResult,
} from './subtitle.types';
import { TRANSLATION_PRESETS } from './translation-presets';

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;
export const GENAI_CLIENT_FACTORY = Symbol('GENAI_CLIENT_FACTORY');

export function buildGeminiModelChain(primaryModel: string): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const candidate of [primaryModel, ...GEMINI_FALLBACK_MODELS]) {
    const trimmed = candidate.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      chain.push(trimmed);
    }
  }
  return chain;
}

export async function callGeminiWithModelFallback(
  client: GenAiInteractionsClient,
  buildRequest: (model: string) => GenAiInteractionRequest,
  options: {
    modelChain: string[];
    startIndex?: number;
    maxRetries: number;
    baseDelayMs: number;
    timeoutMs?: number;
    logger?: Logger;
  },
): Promise<{
  response: GenAiInteractionResponse;
  modelUsed: string;
  modelIndex: number;
}> {
  const start = Math.max(0, options.startIndex ?? 0);
  const timeoutMs = options.timeoutMs ?? 45_000;
  let lastError: unknown;

  for (let idx = start; idx < options.modelChain.length; idx++) {
    const candidateModel = options.modelChain[idx]!;
    try {
      const response = await withExponentialBackoff(
        () =>
          client.interactions.create(buildRequest(candidateModel), {
            retries: { strategy: 'none' },
            timeout_ms: timeoutMs,
          }),
        {
          maxRetries: options.maxRetries,
          baseDelayMs: options.baseDelayMs,
        },
      );
      return { response, modelUsed: candidateModel, modelIndex: idx };
    } catch (error: unknown) {
      lastError = error;
      const hasNext = idx + 1 < options.modelChain.length;
      if (!hasNext || !isFallbackEligibleGenAiError(error)) {
        throw error;
      }
      const nextModel = options.modelChain[idx + 1]!;
      const reason =
        error instanceof Error ? error.message.slice(0, 140) : 'provider error';
      options.logger?.warn(
        `Gemini model "${candidateModel}" failed (${reason}); switching to fallback "${nextModel}".`,
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Gemini models failed.');
}

export interface GenAiJsonResponseFormat {
  type: 'text';
  mime_type: 'application/json';
  schema: Record<string, unknown>;
}

export interface GenAiInteractionRequestOptions {
  timeout_ms?: number;
  retries?: { strategy: 'none' };
}

export interface GenAiInteractionRequest {
  model: string;
  system_instruction: string;
  input: string;
  store: false;
  generation_config?: {
    thinking_level?: 'minimal' | 'low' | 'medium' | 'high';
  };
  response_format: GenAiJsonResponseFormat;
}

export interface GenAiInteractionResponse {
  output_text?: string | null;
}

export interface GenAiInteractionsClient {
  interactions: {
    create(
      request: GenAiInteractionRequest,
      options?: GenAiInteractionRequestOptions,
    ): Promise<GenAiInteractionResponse>;
  };
}

export type GenAiClientFactory = (apiKey: string) => GenAiInteractionsClient;

function buildTranslationOutputSchema(
  targetLanguage: TargetLanguage = 'vi',
): Record<string, unknown> {
  const viDescription =
    targetLanguage === 'en-US'
      ? 'Natural American English (en-US) subtitle translation with no Hanzi remaining.'
      : 'Natural Vietnamese subtitle translation with no Hanzi remaining.';

  return {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: {
          type: 'integer',
          description: 'Exact cue id copied verbatim from input.',
        },
        vi: {
          type: 'string',
          description: viDescription,
        },
      },
      required: ['id', 'vi'],
    },
  };
}

export function createDefaultGenAiClient(apiKey: string): GenAiInteractionsClient {
  const sdkClient = new GoogleGenAI({ apiKey });
  return {
    interactions: {
      create: async (
        request: GenAiInteractionRequest,
        options?: GenAiInteractionRequestOptions,
      ) => {
        const interaction = await sdkClient.interactions.create(
          {
            model: request.model,
            system_instruction: request.system_instruction,
            input: request.input,
            store: request.store,
            ...(request.generation_config
              ? { generation_config: request.generation_config }
              : {}),
            response_format: request.response_format,
          },
          options,
        );
        return { output_text: interaction.output_text };
      },
    },
  };
}

function formatGlossarySection(glossary: GlossaryEntry[] | undefined): string {
  if (!glossary || glossary.length === 0) {
    return '';
  }

  const lines = glossary.map((entry) => {
    const category = entry.category ? ` [${entry.category}]` : '';
    const note = entry.note ? ` — ${entry.note}` : '';
    return `- ${entry.source} => ${entry.target}${category}${note}`;
  });

  return `\nTỪ ĐIỂN BẮT BUỘC (Series Glossary):\n${lines.join('\n')}\n`;
}

function formatPronounSection(rules: PronounRule[] | undefined): string {
  if (!rules || rules.length === 0) {
    return '';
  }

  const lines = rules.map(
    (rule) =>
      `- ${rule.speaker} nói với ${rule.listener}: tự xưng "${rule.selfPronoun}", gọi đối phương "${rule.addressPronoun}"`,
  );

  return `\nMA TRẬN XƯNG HÔ:\n${lines.join('\n')}\n`;
}

function buildSystemInstruction(
  presetId: TranslationPresetId,
  glossary: GlossaryEntry[] | undefined,
  pronounRules: PronounRule[] | undefined,
  sourceLanguage: SourceLanguage = 'zh',
  targetLanguage: TargetLanguage = 'vi',
): string {
  const preset = TRANSLATION_PRESETS[presetId];

  if (targetLanguage === 'en-US') {
    const sourceLabel =
      sourceLanguage === 'vi'
        ? 'Vietnamese'
        : sourceLanguage === 'en'
          ? 'English'
          : sourceLanguage === 'auto'
            ? 'the source speech language'
            : 'Chinese';

    const glossaryEn =
      glossary && glossary.length > 0
        ? `\nMANDATORY GLOSSARY:\n${glossary
            .map((e) => `- ${e.source} => ${e.target}${e.note ? ` (${e.note})` : ''}`)
            .join('\n')}\n`
        : '';
    const pronounEn =
      pronounRules && pronounRules.length > 0
        ? `\nCHARACTER ADDRESS RULES:\n${pronounRules
            .map(
              (r) =>
                `- ${r.speaker} to ${r.listener}: self="${r.selfPronoun}", address="${r.addressPronoun}"`,
            )
            .join('\n')}\n`
        : '';

    return [
      `You are a professional ${sourceLabel} -> American English (en-US) subtitle translator for Content Creators.`,
      `Genre: ${preset.enUsLabel}.`,
      preset.enUsGuidance,
      'Mandatory rules:',
      '1. Translate ONLY lines in LINES_TO_TRANSLATE. Never re-translate READ_ONLY_CONTEXT.',
      '2. Preserve every exact "id" value. Never drop, merge, or split ids.',
      '3. Maintain smooth natural flow when one sentence spans multiple consecutive subtitle lines.',
      '4. Output natural American English (en-US spelling & idioms) in the "vi" field with ZERO Chinese/Hanzi characters remaining. Keep subtitles concise for fast video pacing (<= 42 chars per line; insert "\\n" for balanced 2-line breaks when needed). Do NOT place trailing commas (,) or single periods (.) at the end of a subtitle line (keep ?, !, or ... only when needed).',
      '5. Return strictly valid JSON array: [{"id": number, "vi": string}].',
      glossaryEn,
      pronounEn,
    ]
      .filter((part) => part.length > 0)
      .join('\n');
  }

  const sourceLabelVi =
    sourceLanguage === 'en'
      ? 'Anh'
      : sourceLanguage === 'auto'
        ? 'gốc'
        : 'Trung';

  return [
    `Bạn là biên dịch viên phụ đề ${sourceLabelVi} -> Việt chuyên nghiệp dành cho Content Creator.`,
    `Thể loại: ${preset.label}.`,
    preset.systemGuidance,
    'Quy tắc bắt buộc:',
    '1. Chỉ dịch các dòng trong LINES_TO_TRANSLATE. Không dịch lại phần READ_ONLY_CONTEXT.',
    '2. Giữ nguyên chính xác từng trường "id", không bỏ sót dòng, không gộp hay tách id.',
    '3. Nối mạch ý tự nhiên khi một câu trải dài qua nhiều dòng liên tiếp.',
    '4. Không để sót chữ Hán trong trường "vi". Dịch ngắn gọn, khớp nhịp đọc nhanh của từng câu; mỗi dòng tối đa 42 ký tự (nếu câu dài hãy chèn "\\n" để tách thành 2 dòng ngắn cân đối). KHÔNG đặt dấu phẩy (,) hoặc dấu chấm đơn (.) ở cuối dòng phụ đề (chỉ giữ ?, !, hoặc ... nếu thực sự cần).',
    '5. Trả về đúng JSON array dạng [{"id": number, "vi": string}].',
    formatGlossarySection(glossary),
    formatPronounSection(pronounRules),
  ]
    .filter((part) => part.length > 0)
    .join('\n');
}

function buildChunkPrompt(
  items: TranslationPromptItem[],
  context: TranslationContextItem[],
): string {
  const sections: string[] = [];

  if (context.length > 0) {
    sections.push(`READ_ONLY_CONTEXT:\n${JSON.stringify(context)}`);
  }

  sections.push(`LINES_TO_TRANSLATE:\n${JSON.stringify(items)}`);

  return sections.join('\n\n');
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

function parseTranslatedArray(rawText: string | null | undefined): TranslatedOutputItem[] {
  if (!rawText || rawText.trim().length === 0) {
    throw new Error('Gemini returned an empty translation response.');
  }

  const parsed: unknown = JSON.parse(stripJsonCodeFence(rawText));
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini translation response is not a JSON array.');
  }

  const items: TranslatedOutputItem[] = [];
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const numericId =
      typeof record.id === 'number'
        ? record.id
        : typeof record.id === 'string' && /^\d+$/.test(record.id.trim())
          ? Number(record.id.trim())
          : NaN;
    if (Number.isInteger(numericId) && typeof record.vi === 'string') {
      items.push({ id: numericId, vi: record.vi });
    }
  }

  return items;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class GeminiTranslatorService {
  private readonly logger = new Logger(GeminiTranslatorService.name);
  private readonly clientFactory: GenAiClientFactory;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(GENAI_CLIENT_FACTORY) clientFactory?: GenAiClientFactory,
  ) {
    this.clientFactory = clientFactory ?? createDefaultGenAiClient;
  }

  private resolveApiKey(byokApiKey?: string): string {
    const trimmedByok = byokApiKey?.trim();
    if (trimmedByok) {
      return trimmedByok;
    }

    const envKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (envKey) {
      return envKey;
    }

    throw new Error(
      'Missing Gemini API key. Provide a BYOK apiKey or set GEMINI_API_KEY.',
    );
  }

  private resolveModel(overrideModel?: string): string {
    const trimmed = overrideModel?.trim();
    if (trimmed) {
      return trimmed;
    }

    return (
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      DEFAULT_GEMINI_MODEL
    );
  }

  async translateSubtitles(
    cues: SubtitleCue[],
    options: TranslationOptions,
  ): Promise<TranslationResult> {
    const model = this.resolveModel(options.model);

    if (cues.length === 0) {
      return {
        cues: [],
        missingIds: [],
        chunkCount: 0,
        model,
      };
    }

    const apiKey = this.resolveApiKey(options.apiKey);
    const client = this.clientFactory(apiKey);

    const chunkSize =
      options.chunkSize ??
      Number(
        this.configService.get<string>(
          'TRANSLATION_CHUNK_SIZE',
          String(DEFAULT_CHUNK_SIZE),
        ),
      );
    const contextSize =
      options.contextSize ??
      Number(
        this.configService.get<string>(
          'TRANSLATION_CONTEXT_SIZE',
          String(DEFAULT_CONTEXT_SIZE),
        ),
      );
    const rateLimitMs =
      options.rateLimitMs ??
      Number(this.configService.get<string>('TRANSLATION_RATE_LIMIT_MS', '4000'));
    const maxRetries = options.maxRetries ?? 3;
    const maxMissingRetries = options.maxMissingRetries ?? 2;
    const retryBaseDelayMs = options.retryBaseDelayMs ?? 15_000;

    const targetLanguage = options.targetLanguage ?? 'vi';
    const systemInstruction = buildSystemInstruction(
      options.preset,
      options.glossary,
      options.pronounRules,
      options.sourceLanguage ?? 'zh',
      targetLanguage,
    );
    const outputSchema = buildTranslationOutputSchema(targetLanguage);
    const modelChain = buildGeminiModelChain(model);
    let activeModelIndex = 0;
    let lastUsedModel = model;

    const chunks = buildTranslationChunks(cues, chunkSize);
    const translatedMap = new Map<number, string>();
    const allMissingIds: number[] = [];

    for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
      const chunk = chunks[chunkIdx];
      if (!chunk) {
        continue;
      }

      if (chunkIdx > 0 && rateLimitMs > 0) {
        await sleep(rateLimitMs);
      }

      const startIndex = chunkIdx * chunkSize;
      const context = getContextSlice(cues, startIndex, contextSize, translatedMap);

      let pendingItems = chunk.items;
      for (let missingAttempt = 0; missingAttempt <= maxMissingRetries; missingAttempt++) {
        const prompt = buildChunkPrompt(pendingItems, context);
        const callResult = await callGeminiWithModelFallback(
          client,
          (candidateModel) => ({
            model: candidateModel,
            system_instruction: systemInstruction,
            input: prompt,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: outputSchema,
            },
          }),
          {
            modelChain,
            startIndex: activeModelIndex,
            maxRetries,
            baseDelayMs: retryBaseDelayMs,
            timeoutMs: 45_000,
            logger: this.logger,
          },
        );
        activeModelIndex = callResult.modelIndex;
        lastUsedModel = callResult.modelUsed;

        const outputs = parseTranslatedArray(callResult.response.output_text);
        const merged = mergeChunkTranslations(pendingItems, outputs);

        for (const [id, vi] of merged.translated.entries()) {
          translatedMap.set(id, vi);
        }

        if (merged.missingIds.length === 0) {
          pendingItems = [];
          break;
        }

        const missingSet = new Set(merged.missingIds);
        pendingItems = pendingItems.filter((item) => missingSet.has(item.id));
      }

      if (pendingItems.length > 0) {
        allMissingIds.push(...pendingItems.map((item) => item.id));
      }

      await options.onChunkTranslated?.({
        completedChunks: chunkIdx + 1,
        totalChunks: chunks.length,
        translatedMap,
      });
      options.onChunkProgress?.(chunkIdx + 1, chunks.length);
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
      missingIds: allMissingIds,
      chunkCount: chunks.length,
      model: lastUsedModel,
    };
  }
}
