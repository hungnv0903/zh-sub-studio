import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildGeminiModelChain,
  callGeminiWithModelFallback,
  createDefaultGenAiClient,
  DEFAULT_GEMINI_MODEL,
  GENAI_CLIENT_FACTORY,
  type GenAiClientFactory,
} from './gemini-translator.service';
import type {
  GlossaryEntry,
  GlossaryExtractionOptions,
  SubtitleCue,
} from './subtitle.types';
import { TRANSLATION_PRESETS } from './translation-presets';

const DEFAULT_MAX_GLOSSARY_ENTRIES = 30;
const VALID_CATEGORIES = new Set<GlossaryEntry['category']>([
  'character',
  'location',
  'title',
  'term',
]);

const GLOSSARY_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      source: {
        type: 'string',
        description: 'Original Chinese proper noun, title, location, or domain term.',
      },
      target: {
        type: 'string',
        description: 'Consistent Vietnamese / Sino-Vietnamese translation.',
      },
      category: {
        type: 'string',
        enum: ['character', 'location', 'title', 'term'],
      },
      note: {
        type: 'string',
        description: 'Optional short context hint.',
      },
    },
    required: ['source', 'target', 'category'],
  },
};

function parseGlossaryEntries(rawText: string | null | undefined): GlossaryEntry[] {
  if (!rawText || rawText.trim().length === 0) {
    throw new Error('Gemini returned an empty glossary response.');
  }

  const parsed: unknown = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini glossary response is not a JSON array.');
  }

  const entries: GlossaryEntry[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.source !== 'string' || typeof record.target !== 'string') {
      continue;
    }

    const source = record.source.trim();
    const target = record.target.trim();
    if (!source || !target) {
      continue;
    }

    const rawCategory =
      typeof record.category === 'string'
        ? (record.category as GlossaryEntry['category'])
        : undefined;
    const category =
      rawCategory && VALID_CATEGORIES.has(rawCategory) ? rawCategory : undefined;
    const note =
      typeof record.note === 'string' && record.note.trim().length > 0
        ? record.note.trim()
        : undefined;

    entries.push({ source, target, category, note });
  }

  return entries;
}

@Injectable()
export class GlossaryExtractorService {
  private readonly logger = new Logger(GlossaryExtractorService.name);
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

  async extractGlossary(
    cues: SubtitleCue[],
    options: GlossaryExtractionOptions = {},
  ): Promise<GlossaryEntry[]> {
    const lines = cues
      .map((cue) => cue.zh.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      return [];
    }

    const maxEntries = options.maxEntries ?? DEFAULT_MAX_GLOSSARY_ENTRIES;
    const model =
      options.model?.trim() ||
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      DEFAULT_GEMINI_MODEL;
    const isEnUs = options.targetLanguage === 'en-US';
    const presetLabel = options.preset
      ? isEnUs
        ? TRANSLATION_PRESETS[options.preset].enUsLabel
        : TRANSLATION_PRESETS[options.preset].label
      : isEnUs
        ? 'General'
        : 'Tổng hợp';

    const systemInstruction = isEnUs
      ? [
          'You are an expert script analyst for Chinese -> American English (en-US) localization.',
          `Genre: ${presetLabel}.`,
          `Extract up to ${maxEntries} recurring character names, locations, titles, and domain terms.`,
          'Suggest consistent, natural American English (or Pinyin/Wuxia standard) translations with no duplicates.',
          'Return strictly a JSON array matching the schema.',
        ].join('\n')
      : [
          'Bạn là chuyên gia phân tích kịch bản Trung -> Việt.',
          `Thể loại: ${presetLabel}.`,
          `Hãy trích xuất tối đa ${maxEntries} tên nhân vật, địa danh, danh xưng và thuật ngữ quan trọng xuất hiện nhiều nhất.`,
          'Đề xuất bản dịch tiếng Việt/Hán Việt nhất quán, không trùng lặp.',
          'Trả về đúng JSON array theo lược đồ đã quy định.',
        ].join('\n');

    const client = this.clientFactory(this.resolveApiKey(options.apiKey));
    const { response } = await callGeminiWithModelFallback(
      client,
      (candidateModel) => ({
        model: candidateModel,
        system_instruction: systemInstruction,
        input: lines.join('\n'),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: GLOSSARY_OUTPUT_SCHEMA,
        },
      }),
      {
        modelChain: buildGeminiModelChain(model),
        maxRetries: options.maxRetries ?? 3,
        baseDelayMs: options.retryBaseDelayMs ?? 15_000,
        timeoutMs: 45_000,
        logger: this.logger,
      },
    );

    const rawEntries = parseGlossaryEntries(response.output_text);
    const seen = new Set<string>();
    const deduped: GlossaryEntry[] = [];

    for (const entry of rawEntries) {
      if (seen.has(entry.source)) {
        continue;
      }
      seen.add(entry.source);
      deduped.push(entry);
      if (deduped.length >= maxEntries) {
        break;
      }
    }

    return deduped;
  }
}
