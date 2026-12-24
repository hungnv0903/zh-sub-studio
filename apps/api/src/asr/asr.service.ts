import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Groq, { toFile } from 'groq-sdk';
import { withExponentialBackoff } from '../subtitles/retry';
import type { SubtitleCue } from '../subtitles/subtitle.types';
import {
  normalizeWhisperSegments,
  normalizeWhisperWords,
  type WhisperSegment,
  type WhisperWord,
} from './asr-normalizer';
import {
  GEMINI_ASR_MODEL,
  transcribeWithGeminiAudio,
} from './gemini-asr-fallback';

export const DEFAULT_GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
export const GROQ_CLIENT_FACTORY = Symbol('GROQ_CLIENT_FACTORY');
export const MAX_ASR_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB (Groq Whisper free limit)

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

export interface GroqTranscriptionRequest {
  file: Awaited<ReturnType<typeof toFile>>;
  model: string;
  language: string;
  response_format: 'verbose_json';
  timestamp_granularities?: Array<'word' | 'segment'>;
}

export interface GroqTranscriptionResponse {
  text?: string;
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
  language?: string;
  model?: string;
  apiKey?: string;
  geminiApiKey?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export interface TranscribeAudioResult {
  cues: SubtitleCue[];
  provider: 'groq' | 'gemini';
  model: string;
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
            language: request.language,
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

  private resolveGroqApiKey(byokApiKey?: string): string {
    const trimmedByok = byokApiKey?.trim();
    if (trimmedByok) {
      return trimmedByok;
    }

    const envKey = this.configService.get<string>('GROQ_API_KEY')?.trim();
    if (envKey) {
      return envKey;
    }

    throw new Error(
      'Missing Groq API key for ASR. Provide x-groq-api-key or set GROQ_API_KEY.',
    );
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

    const groqKey =
      input.apiKey?.trim() ||
      this.configService.get<string>('GROQ_API_KEY')?.trim();
    const geminiKey =
      input.geminiApiKey?.trim() ||
      this.configService.get<string>('GEMINI_API_KEY')?.trim();

    if (groqKey) {
      const model =
        input.model?.trim() ||
        this.configService.get<string>('GROQ_WHISPER_MODEL')?.trim() ||
        DEFAULT_GROQ_WHISPER_MODEL;

      try {
        const client = this.clientFactory(groqKey);
        const uploadableFile = await toFile(input.buffer, input.filename, {
          type: input.mimeType || 'audio/mpeg',
        });

        const response = await withExponentialBackoff(
          () =>
            client.audio.transcriptions.create({
              file: uploadableFile,
              model,
              language: input.language ?? 'zh',
              response_format: 'verbose_json',
              timestamp_granularities: ['word', 'segment'],
            }),
          {
            maxRetries: input.maxRetries ?? 2,
            baseDelayMs: input.retryBaseDelayMs ?? 10_000,
          },
        );

        const cues =
          Array.isArray(response.words) && response.words.length > 0
            ? normalizeWhisperWords(response.words)
            : normalizeWhisperSegments(response.segments ?? []);
        if (cues.length === 0 && response.text?.trim()) {
          return {
            cues: normalizeWhisperSegments([
              { start: 0, end: 5, text: response.text.trim() },
            ]),
            provider: 'groq',
            model,
          };
        }

        return {
          cues,
          provider: 'groq',
          model,
        };
      } catch (groqError: unknown) {
        if (!geminiKey) {
          throw groqError;
        }
      }
    }

    if (geminiKey) {
      const cues = await transcribeWithGeminiAudio({
        apiKey: geminiKey,
        buffer: input.buffer,
        mimeType: input.mimeType || 'audio/mpeg',
        languageCode: input.language === 'zh' ? 'zh-CN' : input.language,
      });
      return {
        cues,
        provider: 'gemini',
        model: GEMINI_ASR_MODEL,
      };
    }

    throw new Error(
      'Missing Groq API key for ASR. Provide x-groq-api-key or set GROQ_API_KEY (or Gemini key for fallback).',
    );
  }
}
