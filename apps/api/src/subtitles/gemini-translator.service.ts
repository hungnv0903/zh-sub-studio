import { GoogleGenAI } from '@google/genai';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildTranslationChunks,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CONTEXT_SIZE,
  getContextSlice,
  isSuspectedIdShift,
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
  videoTitle?: string,
  sourceFormat?: 'srt' | 'ass' | 'asr',
): string {
  const preset = TRANSLATION_PRESETS[presetId];
  const cleanTitle = videoTitle?.trim();
  const isAsrSource = sourceFormat === 'asr';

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
      ...(cleanTitle ? [`Video title / story context: "${cleanTitle}".`] : []),
      preset.enUsGuidance,
      'Mandatory rules:',
      '1. Translate ONLY lines in LINES_TO_TRANSLATE. Never re-translate READ_ONLY_CONTEXT.',
      '2. STRICT 1-TO-1 ID LOCK: Return the EXACT same number of objects as LINES_TO_TRANSLATE with every exact "id" copied verbatim. NEVER merge two consecutive lines into one "id" and shift subsequent translations upward (this desyncs subtitles from speech). Even if a line is a short fragment, translate only that fragment inside its own "id".',
      '3. Maintain smooth natural flow when one sentence spans multiple consecutive subtitle lines without shifting any text across "id" boundaries.',
      '4. ZERO OMISSION & BALANCED 2-LINE BREAKS: Translate 100% of the meaning, clauses, and proper names — NEVER truncate or drop trailing clauses just to stay short. If a subtitle exceeds 42 characters, insert "\\n" to split cleanly into 2 balanced lines instead of cutting words. Output natural American English (en-US spelling & idioms) in "vi" with ZERO Chinese/Hanzi characters remaining. Do NOT place trailing commas (,) or single periods (.) at the end of a subtitle line (keep ?, !, or ... only when needed).',
      `5. ASR HOMOPHONE SELF-CORRECTION: ${isAsrSource ? 'These lines were generated by speech-to-text (ASR) and may contain obvious homophone typos (misheard character names, titles, idioms, or verbs).' : 'If a source line contains an obvious speech-to-text homophone typo,'} Use the video title and surrounding dialogue context to infer the intended meaning and translate accurately rather than translating obvious ASR typos literally.`,
      '6. Return strictly valid JSON array: [{"id": number, "vi": string}].',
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
    ...(cleanTitle ? [`Tiêu đề / bối cảnh video: "${cleanTitle}".`] : []),
    preset.systemGuidance,
    'Quy tắc bắt buộc:',
    '1. Chỉ dịch các dòng trong LINES_TO_TRANSLATE. Không dịch lại phần READ_ONLY_CONTEXT.',
    '2. BẮT BUỘC KHỚP 1-ĐỐI-1 THEO "id": Số lượng phần tử JSON trả về PHẢI bằng đúng số lượng dòng trong LINES_TO_TRANSLATE và giữ nguyên từng "id". TUYỆT ĐỐI KHÔNG gộp nghĩa 2 dòng liên tiếp vào cùng 1 "id" rồi đẩy các câu sau lên "id" trước (gây lệch phụ đề khỏi thoại). Kể cả dòng chỉ là mảnh ngắn 1-3 chữ vẫn chỉ dịch đúng phần ý của dòng đó trong đúng "id" của nó.',
    '3. Nối mạch ý tự nhiên khi một câu trải dài qua nhiều dòng liên tiếp nhưng không làm trượt nội dung sang "id" khác.',
    '4. BẢO TOÀN 100% Ý NGHĨA & TÊN RIÊNG (CẤM CẮT XÉN): Dịch đầy đủ trọn vẹn tất cả các vế câu và tên nhân vật/địa danh, TUYỆT ĐỐI KHÔNG cắt bỏ vế sau hay rút gọn làm cụt câu. Khi câu dài hơn 42 ký tự, HÃY CHÈN "\\n" để tách thành 2 dòng ngắn cân đối (~25–42 ký tự/dòng), KHÔNG được cắt bớt chữ để ép vào 1 dòng. Không để sót chữ Hán trong trường "vi". KHÔNG đặt dấu phẩy (,) hoặc dấu chấm đơn (.) ở cuối dòng phụ đề (chỉ giữ ?, !, hoặc ... nếu thực sự cần).',
    `5. TỰ SỬA LỖI ĐỒNG ÂM ASR THEO NGỮ CẢNH: ${isAsrSource ? 'Phụ đề gốc được tách tự động từ giọng nói (ASR) nên có thể bị nhầm chữ đồng âm tiếng Trung (ví dụ tên nhân vật, danh xưng, thành ngữ hoặc động từ bị nghe nhầm như "立马温"→Bật Mã Ôn, "归二"→quy án, "论文"→Đa Văn, "王木"→Vương Mẫu, "去去救回"→đi một lát sẽ về, "手" khi thu pháp bảo→Thu!).' : 'Nếu gặp chữ gốc bị nhầm đồng âm rõ ràng do ASR,'} Hãy dựa vào tiêu đề video và mạch hội thoại để suy luận đúng từ gốc và dịch tự nhiên, chính xác thay vì dịch máy móc theo chữ sai.`,
    '6. Trả về đúng JSON array dạng [{"id": number, "vi": string}].',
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

  sections.push(
    `EXPECTED_COUNT: ${items.length} (Return EXACTLY ${items.length} JSON objects matching each id 1-to-1; never merge lines or shift ids.)`,
  );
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
      options.videoTitle,
      options.sourceFormat,
    );
    const outputSchema = buildTranslationOutputSchema(targetLanguage);
    const modelChain = buildGeminiModelChain(model);
    let activeModelIndex = 0;
    let lastUsedModel = model;

    const chunks = buildTranslationChunks(cues, chunkSize);
    const translatedMap = new Map<number, string>();
    const allMissingIds: number[] = [];

    const translateBatchSafe = async (
      batchItems: TranslationPromptItem[],
      batchContext: TranslationContextItem[],
    ): Promise<number[]> => {
      let pendingItems = batchItems;

      for (let missingAttempt = 0; missingAttempt <= maxMissingRetries; missingAttempt++) {
        const prompt = buildChunkPrompt(pendingItems, batchContext);
        const callResult = await callGeminiWithModelFallback(
          client,
          (candidateModel) => ({
            model: candidateModel,
            system_instruction: systemInstruction,
            input: prompt,
            store: false,
            generation_config: { thinking_level: 'low' },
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
            timeoutMs: 60_000,
            logger: this.logger,
          },
        );
        activeModelIndex = callResult.modelIndex;
        lastUsedModel = callResult.modelUsed;

        const outputs = parseTranslatedArray(callResult.response.output_text);

        // Guard against LLM line-collapsing / ID-shift (e.g. model merged cues 1+2 and pushed
        // subsequent translations into earlier IDs, leaving the tail empty).
        if (isSuspectedIdShift(pendingItems, outputs)) {
          if (pendingItems.length > 5) {
            const subSize = pendingItems.length > 10 ? 10 : 5;
            this.logger.warn(
              `Suspected ID-shift detected on ${pendingItems.length}-line batch (model=${lastUsedModel}); rejecting shifted output and retrying in ${subSize}-line sub-chunks.`,
            );
            const subMissing: number[] = [];
            for (let subStart = 0; subStart < pendingItems.length; subStart += subSize) {
              const subSlice = pendingItems.slice(subStart, subStart + subSize);
              const firstSubId = subSlice[0]?.id;
              const subCueIndex =
                firstSubId !== undefined
                  ? cues.findIndex((c) => c.id === firstSubId)
                  : -1;
              const subContext =
                subCueIndex > 0
                  ? getContextSlice(cues, subCueIndex, contextSize, translatedMap)
                  : batchContext;
              const missingInSub = await translateBatchSafe(subSlice, subContext);
              subMissing.push(...missingInSub);
            }
            return subMissing;
          }

          // For tiny batches (<= 5), reject shifted output and retry once more if attempts remain
          if (missingAttempt < maxMissingRetries) {
            continue;
          }
        }

        const merged = mergeChunkTranslations(pendingItems, outputs);

        for (const [id, vi] of merged.translated.entries()) {
          translatedMap.set(id, vi);
        }

        if (merged.missingIds.length === 0) {
          return [];
        }

        const missingSet = new Set(merged.missingIds);
        pendingItems = pendingItems.filter((item) => missingSet.has(item.id));
      }

      return pendingItems.map((item) => item.id);
    };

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

      const missingInChunk = await translateBatchSafe(chunk.items, context);
      if (missingInChunk.length > 0) {
        allMissingIds.push(...missingInChunk);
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
