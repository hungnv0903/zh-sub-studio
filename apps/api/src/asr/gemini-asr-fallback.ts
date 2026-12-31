import { GoogleGenAI } from '@google/genai';
import type { SubtitleCue } from '../subtitles/subtitle.types';
import {
  msToSrtTimestamp,
  normalizeWhisperWords,
  type WhisperWord,
} from './asr-normalizer';

export const GEMINI_ASR_MODEL = 'gemini-transcribe-1';

export interface GeminiWordInfo {
  start_index?: number;
  end_index?: number;
  start_offset?: string;
  end_offset?: string;
}

export function parseOffsetMs(offset: string | undefined): number {
  if (!offset) return 0;
  const match = /^([\d.]+)s$/i.exec(offset.trim());
  if (!match || !match[1]) return 0;
  return Math.max(0, Math.round(Number(match[1]) * 1000));
}

export function sliceUtf8Bytes(
  text: string,
  startByte: number,
  endByte: number,
): string {
  const bytes = Buffer.from(text, 'utf8');
  const safeStart = Math.max(0, Math.min(bytes.length, startByte));
  const safeEnd = Math.max(safeStart, Math.min(bytes.length, endByte));
  return bytes.subarray(safeStart, safeEnd).toString('utf8');
}

export function groupGeminiWordsIntoCues(
  fullText: string,
  words: GeminiWordInfo[],
  language?: string,
): SubtitleCue[] {
  const cleanFull = fullText.trim();
  if (!cleanFull) return [];

  if (words.length === 0) {
    return [
      {
        id: 1,
        startTime: msToSrtTimestamp(0),
        endTime: msToSrtTimestamp(5000),
        startMs: 0,
        endMs: 5000,
        zh: cleanFull,
      },
    ];
  }

  const normalizedWords: WhisperWord[] = words.map((word) => {
    const startByte = word.start_index ?? 0;
    const endByte = word.end_index ?? startByte;
    const piece = sliceUtf8Bytes(fullText, startByte, endByte);
    const startMs = parseOffsetMs(word.start_offset);
    const endMs = Math.max(startMs, parseOffsetMs(word.end_offset));
    return {
      word: piece,
      start: startMs / 1000,
      end: endMs / 1000,
    };
  });

  return normalizeWhisperWords(normalizedWords, {
    pauseSplitMs: 350,
    language,
  });
}

export async function transcribeWithGeminiAudio(params: {
  apiKey: string;
  buffer: Buffer;
  mimeType: string;
  languageCode?: string;
}): Promise<SubtitleCue[]> {
  // gemini-transcribe-1 requires v1beta
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { apiVersion: 'v1beta' },
  });

  const normalizedMime = params.mimeType === 'audio/mp3' ? 'audio/mpeg' : params.mimeType;

  const interaction = await ai.interactions.create({
    model: GEMINI_ASR_MODEL,
    store: false,
    input: [
      {
        type: 'audio',
        data: params.buffer.toString('base64'),
        mime_type: normalizedMime || 'audio/mpeg',
      },
    ],
    generation_config: {
      transcription_config: {
        mode: {
          type: 'verbatim',
          timestamp_granularities: ['word'],
        },
        ...(params.languageCode
          ? { language_codes: [params.languageCode] }
          : {}),
      },
    },
  });

  const text = interaction.output_text ?? '';
  const words: GeminiWordInfo[] = [];

  const steps = (interaction as unknown as {
    steps?: Array<{
      type?: string;
      content?: Array<{
        text?: string;
        word_info?: GeminiWordInfo[];
      }>;
    }>;
  }).steps;

  if (Array.isArray(steps)) {
    for (const step of steps) {
      if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (const block of step.content) {
        if (Array.isArray(block.word_info)) {
          words.push(...block.word_info);
        }
      }
    }
  }

  return groupGeminiWordsIntoCues(text, words, params.languageCode);
}
