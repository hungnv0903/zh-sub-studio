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
  PronounRule,
  SourceLanguage,
  SubtitleCue,
  TargetLanguage,
  TranslationPresetId,
} from './subtitle.types';
import { TRANSLATION_PRESETS } from './translation-presets';

export type RewriteStyle = 'shorter' | 'natural' | 'sino_vietnamese';

export interface RewriteOption {
  style: RewriteStyle;
  text: string;
}

export interface InlineRewriteRequest {
  target: SubtitleCue;
  previousCues?: SubtitleCue[];
  nextCues?: SubtitleCue[];
  preset: TranslationPresetId;
  sourceLanguage?: SourceLanguage;
  targetLanguage?: TargetLanguage;
  glossary?: GlossaryEntry[];
  pronounRules?: PronounRule[];
  apiKey?: string;
  model?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

const VALID_STYLES = new Set<RewriteStyle>(['shorter', 'natural', 'sino_vietnamese']);

const REWRITE_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      style: {
        type: 'string',
        enum: ['shorter', 'natural', 'sino_vietnamese'],
      },
      text: {
        type: 'string',
        description: 'Rewritten Vietnamese subtitle line with no Hanzi remaining.',
      },
    },
    required: ['style', 'text'],
  },
};

function sanitizeCueContext(cues: SubtitleCue[] | undefined) {
  return (cues ?? []).map((cue) => ({
    id: cue.id,
    zh: cue.zh,
    ...(cue.vi ? { vi: cue.vi } : {}),
  }));
}

function parseRewriteOptions(rawText: string | null | undefined): RewriteOption[] {
  if (!rawText || rawText.trim().length === 0) {
    throw new Error('Gemini returned an empty rewrite response.');
  }

  const parsed: unknown = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini rewrite response is not a JSON array.');
  }

  const options: RewriteOption[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.style !== 'string' || typeof record.text !== 'string') {
      continue;
    }
    const style = record.style as RewriteStyle;
    const text = record.text.trim();
    if (!VALID_STYLES.has(style) || !text) {
      continue;
    }
    options.push({ style, text });
  }

  return options;
}

@Injectable()
export class InlineRewriteService {
  private readonly logger = new Logger(InlineRewriteService.name);
  private readonly clientFactory: GenAiClientFactory;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(GENAI_CLIENT_FACTORY) clientFactory?: GenAiClientFactory,
  ) {
    this.clientFactory = clientFactory ?? createDefaultGenAiClient;
  }

  private resolveApiKey(byokApiKey?: string): string {
    const trimmed = byokApiKey?.trim();
    if (trimmed) {
      return trimmed;
    }

    const envKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (envKey) {
      return envKey;
    }

    throw new Error(
      'Missing Gemini API key. Provide a BYOK apiKey or set GEMINI_API_KEY.',
    );
  }

  async rewriteLine(request: InlineRewriteRequest): Promise<RewriteOption[]> {
    const apiKey = this.resolveApiKey(request.apiKey);
    const model =
      request.model?.trim() ||
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      DEFAULT_GEMINI_MODEL;

    const preset = TRANSLATION_PRESETS[request.preset];
    const glossaryLines = (request.glossary ?? []).map(
      (g) => `- ${g.source} => ${g.target}`,
    );
    const pronounLines = (request.pronounRules ?? []).map(
      (r) =>
        `- ${r.speaker} -> ${r.listener}: tự xưng "${r.selfPronoun}", gọi "${r.addressPronoun}"`,
    );

    const isEnUs =
      request.targetLanguage === 'en-US' ||
      (request.targetLanguage === 'none' && request.sourceLanguage === 'en');

    const systemInstruction = isEnUs
      ? [
          'You are a professional American English (en-US) subtitle editor.',
          `Genre: ${preset.enUsLabel}. ${preset.enUsGuidance}`,
          'Propose exactly 3 rewrite options for the target subtitle line:',
          '1. "shorter": tighter and punchier (easier to read, lower CPS).',
          '2. "natural": smooth, idiomatic conversational American English.',
          '3. "sino_vietnamese": more formal, literary, or faithful to original nuance.',
          'Leave ZERO Hanzi characters. Return strictly a JSON array matching the schema.',
          glossaryLines.length > 0 ? `\nGLOSSARY:\n${glossaryLines.join('\n')}` : '',
          pronounLines.length > 0 ? `\nADDRESS RULES:\n${pronounLines.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          'Bạn là biên tập viên phụ đề Trung -> Việt.',
          `Thể loại: ${preset.label}. ${preset.systemGuidance}`,
          'Đề xuất đúng 3 phương án viết lại cho câu phụ đề mục tiêu:',
          '1. "shorter": ngắn gọn súc tích hơn (dễ đọc, giảm CPS).',
          '2. "natural": tự nhiên, mượt mà, giàu cảm xúc hội thoại.',
          '3. "sino_vietnamese": thiên về văn phong/từ Hán Việt chuẩn mực hơn.',
          'Không để sót chữ Hán. Trả về đúng JSON array theo lược đồ.',
          glossaryLines.length > 0 ? `\nTỪ ĐIỂN:\n${glossaryLines.join('\n')}` : '',
          pronounLines.length > 0 ? `\nXƯNG HÔ:\n${pronounLines.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n');

    const payload = {
      previousContext: sanitizeCueContext(request.previousCues),
      target: {
        id: request.target.id,
        zh: request.target.zh,
        currentVi: request.target.vi ?? '',
      },
      nextContext: sanitizeCueContext(request.nextCues),
    };

    const client = this.clientFactory(apiKey);
    const { response } = await callGeminiWithModelFallback(
      client,
      (candidateModel) => ({
        model: candidateModel,
        system_instruction: systemInstruction,
        input: JSON.stringify(payload),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: REWRITE_OUTPUT_SCHEMA,
        },
      }),
      {
        modelChain: buildGeminiModelChain(model),
        maxRetries: request.maxRetries ?? 2,
        baseDelayMs: request.retryBaseDelayMs ?? 10_000,
        timeoutMs: 30_000,
        logger: this.logger,
      },
    );

    return parseRewriteOptions(response.output_text);
  }
}
