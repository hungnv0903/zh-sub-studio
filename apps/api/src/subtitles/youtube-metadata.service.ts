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
  SourceLanguage,
  SubtitleCue,
  TargetLanguage,
  TranslationPresetId,
} from './subtitle.types';
import { TRANSLATION_PRESETS } from './translation-presets';

export type YoutubeFormat = 'shorts' | 'long';
export type YoutubeTone =
  | 'curiosity'
  | 'storytelling'
  | 'educational'
  | 'entertainment';

export interface YoutubeMetadataResult {
  titles: string[];
  description: string;
  hashtags: string[];
  tags: string[];
  format: YoutubeFormat;
  tone: YoutubeTone;
  generatedAt: string;
}

export interface GenerateYoutubeMetadataOptions {
  projectTitle?: string;
  preset?: TranslationPresetId;
  sourceLanguage?: SourceLanguage;
  targetLanguage?: TargetLanguage;
  format?: YoutubeFormat;
  tone?: YoutubeTone;
  model?: string;
  apiKey?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

const TONE_LABELS_EN: Record<YoutubeTone, string> = {
  curiosity: 'Curiosity-driven, high-CTR hook without spammy clickbait',
  storytelling: 'Engaging storytelling / movie recap style with strong emotional hooks',
  educational: 'Clear, concise, trustworthy educational explainer style',
  entertainment: 'Punchy, fun, trend-aware American TikTok/Shorts entertainment tone',
};

const TONE_LABELS: Record<YoutubeTone, string> = {
  curiosity: 'Tò mò, giật tít tự nhiên, tạo điểm nhấn kịch tính (không spam quá lố)',
  storytelling: 'Kể chuyện cuốn hút, review phim / phân tích diễn biến giàu cảm xúc',
  educational: 'Chia sẻ kiến thức rõ ràng, súc tích, đáng tin cậy và dễ hiểu',
  entertainment: 'Giải trí bắt trend, trẻ trung, gần gũi phong cách TikTok/Shorts',
};

const YOUTUBE_METADATA_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    titles: {
      type: 'array',
      description:
        'Exactly 4 catchy Vietnamese YouTube title suggestions, each <= 72 characters so mobile does not truncate them.',
      items: { type: 'string' },
    },
    description: {
      type: 'string',
      description:
        'Ready-to-paste Vietnamese YouTube description (2-3 crisp paragraphs + natural call-to-action, no hashtags inside since hashtags are returned separately).',
    },
    hashtags: {
      type: 'array',
      description: '5 to 8 relevant Vietnamese/English hashtags starting with #.',
      items: { type: 'string' },
    },
    tags: {
      type: 'array',
      description:
        '8 to 12 concise YouTube SEO keyword tags without # for YouTube Studio Tags box.',
      items: { type: 'string' },
    },
  },
  required: ['titles', 'description', 'hashtags', 'tags'],
};

function normalizeHashtag(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '');
  return cleaned ? `#${cleaned}` : '';
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
}

function parseYoutubeMetadataResponse(
  rawText: string | null | undefined,
  format: YoutubeFormat,
  tone: YoutubeTone,
): YoutubeMetadataResult {
  if (!rawText || rawText.trim().length === 0) {
    throw new Error('Gemini returned an empty YouTube metadata response.');
  }

  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Gemini YouTube metadata response is not a JSON object.');
  }

  const record = parsed as Record<string, unknown>;

  const titles = Array.isArray(record.titles)
    ? Array.from(
        new Set(
          record.titles
            .filter((item): item is string => typeof item === 'string')
            .map((t) => t.replace(/\s+/g, ' ').trim())
            .filter((t) => t.length > 0),
        ),
      ).slice(0, 5)
    : [];

  const description =
    typeof record.description === 'string' ? record.description.trim() : '';

  const hashtags = Array.isArray(record.hashtags)
    ? Array.from(
        new Set(
          record.hashtags
            .filter((item): item is string => typeof item === 'string')
            .map(normalizeHashtag)
            .filter((h) => h.length > 1),
        ),
      ).slice(0, 10)
    : [];

  if (format === 'shorts' && !hashtags.some((h) => h.toLowerCase() === '#shorts')) {
    hashtags.unshift('#shorts');
  }

  const tags = Array.isArray(record.tags)
    ? Array.from(
        new Set(
          record.tags
            .filter((item): item is string => typeof item === 'string')
            .map(normalizeTag)
            .filter((t) => t.length > 0),
        ),
      ).slice(0, 15)
    : [];

  if (titles.length === 0 || !description) {
    throw new Error('Gemini did not return valid title and description.');
  }

  return {
    titles,
    description,
    hashtags,
    tags,
    format,
    tone,
    generatedAt: new Date().toISOString(),
  };
}

@Injectable()
export class YoutubeMetadataService {
  private readonly logger = new Logger(YoutubeMetadataService.name);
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

  async generateMetadata(
    cues: SubtitleCue[],
    options: GenerateYoutubeMetadataOptions = {},
  ): Promise<YoutubeMetadataResult> {
    // Strictly isolate script text (no timestamps) per engineering constraints
    const scriptLines = cues
      .map((cue) => (cue.vi?.trim() || cue.zh.trim()).replace(/\*([^*]+)\*/g, '$1'))
      .filter((line) => line.length > 0);

    if (scriptLines.length === 0) {
      throw new Error(
        'Dự án chưa có nội dung phụ đề để tạo tiêu đề và mô tả YouTube.',
      );
    }

    const format: YoutubeFormat = options.format ?? 'shorts';
    const tone: YoutubeTone = options.tone ?? 'curiosity';
    const model =
      options.model?.trim() ||
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      DEFAULT_GEMINI_MODEL;
    const isEnUs =
      options.targetLanguage === 'en-US' ||
      (options.targetLanguage === 'none' && options.sourceLanguage === 'en');

    const presetLabel = options.preset
      ? isEnUs
        ? TRANSLATION_PRESETS[options.preset].enUsLabel
        : TRANSLATION_PRESETS[options.preset].label
      : isEnUs
        ? 'General'
        : 'Tổng hợp';

    const joinedScript = scriptLines.join('\n').slice(0, 6_500);

    const systemInstruction = isEnUs
      ? [
          'You are an expert American English (en-US) YouTube SEO & Growth strategist for Content Creators.',
          `Video genre: ${presetLabel}.`,
          format === 'shorts'
            ? 'Format: YouTube Shorts (vertical short video). Write ultra-punchy titles (40-65 chars) leading with the strongest hook, plus a crisp 2-paragraph description and subscribe CTA.'
            : 'Format: Standard horizontal YouTube video. Write SEO-optimized titles (50-72 chars) sparking curiosity, plus a structured 2-3 paragraph description summarizing the video value and a comment/subscribe CTA.',
          `Tone: ${TONE_LABELS_EN[tone]}.`,
          'Mandatory rules:',
          '- Write 100% natural American English (en-US spelling) faithful to the script below; never invent events not in the video.',
          '- Do NOT include markdown formatting (** or __) in titles or description so creators can paste directly into YouTube Studio.',
          '- Return strictly a JSON object matching the schema.',
        ].join('\n')
      : [
          'Bạn là chuyên gia tối ưu nội dung & SEO YouTube tiếng Việt cho Content Creator.',
          `Thể loại video: ${presetLabel}.`,
          format === 'shorts'
            ? 'Định dạng: YouTube Shorts (video dọc ngắn). Tiêu đề cực gọn (40–65 ký tự), đi thẳng vào điểm hấp dẫn nhất; mô tả ngắn gọn 2 đoạn + lời kêu gọi đăng ký kênh.'
            : 'Định dạng: Video YouTube ngang tiêu chuẩn. Tiêu đề chuẩn SEO (50–72 ký tự) gợi tò mò rõ chủ đề; mô tả 2–3 đoạn mạch lạc tóm tắt giá trị video + lời kêu gọi bình luận/đăng ký kênh.',
          `Phong cách viết: ${TONE_LABELS[tone]}.`,
          'Nguyên tắc bắt buộc:',
          '- Viết 100% tiếng Việt tự nhiên, sát nội dung kịch bản bên dưới, không bịa đặt chi tiết không có trong video.',
          '- Không dùng ký tự markdown (** hoặc __) trong tiêu đề hoặc mô tả để người dùng dán thẳng lên YouTube.',
          '- Trả về đúng JSON object theo lược đồ quy định.',
        ].join('\n');

    const client = this.clientFactory(this.resolveApiKey(options.apiKey));
    const { response } = await callGeminiWithModelFallback(
      client,
      (candidateModel) => ({
        model: candidateModel,
        system_instruction: systemInstruction,
        input: [
          options.projectTitle ? `Tên dự án hiện tại: ${options.projectTitle}` : '',
          'Kịch bản video:',
          joinedScript,
        ]
          .filter(Boolean)
          .join('\n'),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: YOUTUBE_METADATA_SCHEMA,
        },
      }),
      {
        modelChain: buildGeminiModelChain(model),
        maxRetries: options.maxRetries ?? 2,
        baseDelayMs: options.retryBaseDelayMs ?? 3_000,
        timeoutMs: 35_000,
        logger: this.logger,
      },
    );

    return parseYoutubeMetadataResponse(response.output_text, format, tone);
  }
}
