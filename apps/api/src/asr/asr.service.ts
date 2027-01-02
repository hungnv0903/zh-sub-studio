import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Groq, { toFile } from 'groq-sdk';
import { withExponentialBackoff } from '../subtitles/retry';
import type { SourceLanguage, SubtitleCue } from '../subtitles/subtitle.types';
import {
  normalizeWhisperSegments,
  reconcileWordsAndSegments,
  type WhisperSegment,
  type WhisperWord,
} from './asr-normalizer';
import {
  GEMINI_ASR_MODEL,
  transcribeWithGeminiAudio,
} from './gemini-asr-fallback';

export const DEFAULT_GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
export const ACCURATE_GROQ_WHISPER_MODEL = 'whisper-large-v3';
export const GROQ_CLIENT_FACTORY = Symbol('GROQ_CLIENT_FACTORY');
export const MAX_ASR_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB (Groq Whisper free limit)

export type AsrEngineMode = 'fast' | 'accurate' | 'gemini';

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.ogg',
  '.wav',
  '.m4a',
  '.flac',
  '.opus',
  '.webm',
]);

const REJECTED_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.avi', '.flv']);

const WHISPER_PROMPTS_BY_LANGUAGE: Record<Exclude<SourceLanguage, 'auto'>, string> = {
  zh: '以下是普通话对话字幕，请使用简体中文并正确添加标点符号，例如：你好，请问这是什么？太好了！',
  vi: 'Đây là phụ đề hội thoại tiếng Việt chuẩn, có dấu câu đầy đủ như dấu phẩy, dấu chấm, dấu hỏi chấm và dấu chấm than.',
  en: 'This is a natural English transcript with proper punctuation, capitalization, commas, periods, and question marks.',
};

const GEMINI_LANG_CODES: Record<Exclude<SourceLanguage, 'auto'>, string> = {
  zh: 'zh-CN',
  vi: 'vi-VN',
  en: 'en-US',
};

export interface GroqTranscriptionRequest {
  file: Awaited<ReturnType<typeof toFile>>;
  model: string;
  language?: string;
  prompt?: string;
  response_format: 'verbose_json';
  timestamp_granularities?: Array<'word' | 'segment'>;
}

export interface GroqTranscriptionResponse {
  text?: string;
  language?: string;
  segments?: WhisperSegment[];
  words?: WhisperWord[];
}

export interface GroqTranscriptionClient {
  audio: {
    transcriptions: {
      create(request: GroqTranscriptionRequest): Promise<GroqTranscriptionResponse>;
    };
  };
}

export type GroqClientFactory = (apiKey: string) => GroqTranscriptionClient;

export interface TranscribeAudioInput {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  language?: SourceLanguage | string;
  engine?: AsrEngineMode;
  model?: string;
  apiKey?: string;
  geminiApiKey?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export interface TranscribeAudioResult {
  cues: SubtitleCue[];
  words?: WhisperWord[];
  detectedLanguage?: string;
  provider: 'groq' | 'gemini';
  model: string;
}

function resolveWhisperLanguageAndPrompt(rawLanguage?: string): {
  language?: string;
  prompt?: string;
} {
  const normalized = (rawLanguage ?? 'zh').trim().toLowerCase();
  if (!normalized || normalized === 'auto') {
    return {};
  }
  if (normalized === 'zh' || normalized === 'zh-cn') {
    return { language: 'zh', prompt: WHISPER_PROMPTS_BY_LANGUAGE.zh };
  }
  if (normalized === 'vi' || normalized === 'vi-vn') {
    return { language: 'vi', prompt: WHISPER_PROMPTS_BY_LANGUAGE.vi };
  }
  if (normalized === 'en' || normalized === 'en-us') {
    return { language: 'en', prompt: WHISPER_PROMPTS_BY_LANGUAGE.en };
  }
  return { language: normalized };
}

function resolveGeminiLanguageCode(rawLanguage?: string): string | undefined {
  const normalized = (rawLanguage ?? 'zh').trim().toLowerCase();
  if (!normalized || normalized === 'auto') return undefined;
  if (normalized === 'zh' || normalized === 'zh-cn') return GEMINI_LANG_CODES.zh;
  if (normalized === 'vi' || normalized === 'vi-vn') return GEMINI_LANG_CODES.vi;
  if (normalized === 'en' || normalized === 'en-us') return GEMINI_LANG_CODES.en;
  return rawLanguage;
}

function createDefaultGroqClient(apiKey: string): GroqTranscriptionClient {
  const groq = new Groq({ apiKey });
  return {
    audio: {
      transcriptions: {
        create: async (request: GroqTranscriptionRequest) => {
          const response = (await groq.audio.transcriptions.create({
            file: request.file,
            model: request.model,
            ...(request.language ? { language: request.language } : {}),
            ...(request.prompt ? { prompt: request.prompt } : {}),
            response_format: request.response_format,
            ...(request.timestamp_granularities
              ? { timestamp_granularities: request.timestamp_granularities }
              : {}),
          })) as unknown as GroqTranscriptionResponse;
          return response;
        },
      },
    },
  };
}

function extractExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  if (lastDot === -1) return '';
  return filename.slice(lastDot).toLowerCase();
}

@Injectable()
export class AsrService {
  private readonly clientFactory: GroqClientFactory;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(GROQ_CLIENT_FACTORY) clientFactory?: GroqClientFactory,
  ) {
    this.clientFactory = clientFactory ?? createDefaultGroqClient;
  }

  private validateAudioOnly(input: TranscribeAudioInput): void {
    const mime = input.mimeType.trim().toLowerCase();
    const ext = extractExtension(input.filename);

    if (REJECTED_VIDEO_EXTENSIONS.has(ext) || (mime.startsWith('video/') && mime !== 'video/webm')) {
      throw new Error(
        'Only compressed audio files are accepted for ASR. Extract audio client-side first.',
      );
    }

    if (!mime.startsWith('audio/') && !ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
      throw new Error(
        `Unsupported audio format "${input.filename}". Accepted: mp3, ogg, wav, m4a, flac, opus, webm.`,
      );
    }

    if (input.buffer.length === 0) {
      throw new Error('Audio buffer is empty.');
    }

    if (input.buffer.length > MAX_ASR_AUDIO_BYTES) {
      throw new Error('Audio file exceeds the 25 MB limit for ASR.');
    }
  }

  async transcribeAudio(input: TranscribeAudioInput): Promise<TranscribeAudioResult> {
    this.validateAudioOnly(input);

    const engine: AsrEngineMode = input.engine ?? 'fast';
    const groqKey =
      input.apiKey?.trim() ||
      this.configService.get<string>('GROQ_API_KEY')?.trim();
    const geminiKey =
      input.geminiApiKey?.trim() ||
      this.configService.get<string>('GEMINI_API_KEY')?.trim();

    if (engine === 'gemini') {
      if (!geminiKey) {
        if (!groqKey) {
          throw new Error(
            'Missing Gemini API key for Gemini Audio ASR. Provide x-gemini-api-key or set GEMINI_API_KEY.',
          );
        }
      } else {
        try {
          const geminiResult = await transcribeWithGeminiAudio({
            apiKey: geminiKey,
            buffer: input.buffer,
            mimeType: input.mimeType || 'audio/mpeg',
            languageCode: resolveGeminiLanguageCode(input.language),
          });
          return {
            cues: geminiResult.cues,
            ...(geminiResult.words?.length ? { words: geminiResult.words } : {}),
            provider: 'gemini',
            model: GEMINI_ASR_MODEL,
          };
        } catch (geminiError: unknown) {
          // Graceful resilience: if Gemini Audio hits quota/network error and Groq key exists,
          // fall back seamlessly to full whisper-large-v3 below instead of failing the upload.
          if (!groqKey) {
            throw geminiError;
          }
        }
      }
    }

    if (groqKey) {
      const model =
        input.model?.trim() ||
        (engine === 'accurate' || engine === 'gemini'
          ? ACCURATE_GROQ_WHISPER_MODEL
          : this.configService.get<string>('GROQ_WHISPER_MODEL')?.trim() ||
            DEFAULT_GROQ_WHISPER_MODEL);

      try {
        const client = this.clientFactory(groqKey);
        const uploadableFile = await toFile(input.buffer, input.filename, {
          type: input.mimeType || 'audio/mpeg',
        });

        const { language, prompt } = resolveWhisperLanguageAndPrompt(input.language);

        const response = await withExponentialBackoff(
          () =>
            client.audio.transcriptions.create({
              file: uploadableFile,
              model,
              ...(language ? { language } : {}),
              ...(prompt ? { prompt } : {}),
              response_format: 'verbose_json',
              timestamp_granularities: ['word', 'segment'],
            }),
          {
            maxRetries: input.maxRetries ?? 2,
            baseDelayMs: input.retryBaseDelayMs ?? 10_000,
          },
        );

        const effectiveLang = language ?? response.language;
        const reconciled = reconcileWordsAndSegments(
          response.words ?? [],
          response.segments ?? [],
          { language: effectiveLang },
        );
        const cues = reconciled.cues;

        if (cues.length === 0 && response.text?.trim()) {
          return {
            cues: normalizeWhisperSegments(
              [{ start: 0, end: 5, text: response.text.trim() }],
              { language: effectiveLang },
            ),
            detectedLanguage: response.language,
            provider: 'groq',
            model,
          };
        }

        // In accurate rescue mode, if Groq still heard 0 speech (e.g. loud BGM), try Gemini Audio
        if (cues.length === 0 && engine === 'accurate' && geminiKey) {
          const geminiResult = await transcribeWithGeminiAudio({
            apiKey: geminiKey,
            buffer: input.buffer,
            mimeType: input.mimeType || 'audio/mpeg',
            languageCode: resolveGeminiLanguageCode(input.language),
          });
          return {
            cues: geminiResult.cues,
            ...(geminiResult.words?.length ? { words: geminiResult.words } : {}),
            provider: 'gemini',
            model: GEMINI_ASR_MODEL,
          };
        }

        return {
          cues,
          // Always forward complete reconciled words (original Whisper words + any recovered segments)
          ...(reconciled.words.length > 0 ? { words: reconciled.words } : {}),
          detectedLanguage: response.language,
          provider: 'groq',
          model,
        };
      } catch (groqError: unknown) {
        if (!geminiKey || engine === 'gemini') {
          throw groqError;
        }
      }
    }

    if (geminiKey) {
      const geminiResult = await transcribeWithGeminiAudio({
        apiKey: geminiKey,
        buffer: input.buffer,
        mimeType: input.mimeType || 'audio/mpeg',
        languageCode: resolveGeminiLanguageCode(input.language),
      });
      return {
        cues: geminiResult.cues,
        ...(geminiResult.words?.length ? { words: geminiResult.words } : {}),
        provider: 'gemini',
        model: GEMINI_ASR_MODEL,
      };
    }

    throw new Error(
      'Missing Groq API key for ASR. Provide x-groq-api-key or set GROQ_API_KEY (or Gemini key for fallback).',
    );
  }
}
