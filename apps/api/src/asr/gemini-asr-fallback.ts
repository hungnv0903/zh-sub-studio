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
  speaker?: string;
}

// Gemini Transcribe 1 supports speaker diarization for recordings <= 15 min (~3.6 MB at 32kbps MP3)
const MAX_DIARIZATION_BYTES = 3_600_000;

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

export function buildWhisperWordsFromGemini(
  fullText: string,
  words: GeminiWordInfo[],
): WhisperWord[] {
  const out: WhisperWord[] = [];
  for (const word of words) {
    const startByte = word.start_index ?? 0;
    const endByte = word.end_index ?? startByte;
    const piece = sliceUtf8Bytes(fullText, startByte, endByte);
    if (!piece.trim()) continue;
    const startMs = parseOffsetMs(word.start_offset);
    const endMs = Math.max(startMs, parseOffsetMs(word.end_offset));
    out.push({
      word: piece,
      start: startMs / 1000,
      end: endMs / 1000,
      ...(word.speaker ? { speaker: word.speaker } : {}),
    });
  }
  return out;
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

  const normalizedWords = buildWhisperWordsFromGemini(fullText, words);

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
}): Promise<{ cues: SubtitleCue[]; words?: WhisperWord[] }> {
  // gemini-transcribe-1 requires v1beta
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { apiVersion: 'v1beta' },
  });

  const normalizedMime = params.mimeType === 'audio/mp3' ? 'audio/mpeg' : params.mimeType;
  const audioBase64 = params.buffer.toString('base64');
  const allowDiarization = params.buffer.length <= MAX_DIARIZATION_BYTES;

  const callTranscribe = (useDiarization: boolean) =>
    ai.interactions.create(
      {
        model: GEMINI_ASR_MODEL,
        store: false,
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: normalizedMime || 'audio/mpeg',
          },
        ],
        generation_config: {
          transcription_config: {
            mode: {
              type: 'verbatim',
              timestamp_granularities: ['word'],
              ...(useDiarization ? { diarization_mode: 'speaker' as const } : {}),
            },
            ...(params.languageCode
              ? { language_codes: [params.languageCode] }
              : {}),
          },
        },
      },
      {
        retries: { strategy: 'none' },
        timeout_ms: 120_000,
      },
    );

  let interaction;
  try {
    interaction = await callTranscribe(allowDiarization);
  } catch (err: unknown) {
    // If an audio file exceeded Gemini's 15-minute diarization cap, retry seamlessly without diarization
    if (allowDiarization) {
      interaction = await callTranscribe(false);
    } else {
      throw err;
    }
  }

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

  const whisperWords = buildWhisperWordsFromGemini(text, words);
  const cues = groupGeminiWordsIntoCues(text, words, params.languageCode);
  return {
    cues,
    ...(whisperWords.length > 0 ? { words: whisperWords } : {}),
  };
}
