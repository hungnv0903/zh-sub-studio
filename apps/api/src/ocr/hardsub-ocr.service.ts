import { GoogleGenAI } from '@google/genai';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { msToSrtTimestamp } from '../asr/asr-normalizer';
import { DEFAULT_GEMINI_MODEL } from '../subtitles/gemini-translator.service';
import { withExponentialBackoff } from '../subtitles/retry';
import type { SubtitleCue } from '../subtitles/subtitle.types';

export const OCR_VISION_CLIENT = Symbol('OCR_VISION_CLIENT');

export interface OcrFrameInput {
  timestampMs: number;
  imageBase64: string;
  mimeType?: string;
}

export interface OcrFrameResult {
  timestampMs: number;
  text: string;
}

export interface OcrVisionClient {
  extractText(
    apiKey: string,
    model: string,
    imageBase64: string,
    mimeType: string,
  ): Promise<string>;
}

const defaultVisionClient: OcrVisionClient = {
  extractText: async (apiKey, model, imageBase64, mimeType) => {
    const ai = new GoogleGenAI({ apiKey });
    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

    const interaction = await ai.interactions.create({
      model,
      store: false,
      system_instruction:
        'Read ONLY the hardcoded Chinese subtitle text visible in this cropped frame. Return {"text": "..."} with empty string if no subtitle text is present. Do not translate.',
      input: [
        {
          type: 'image',
          data: cleanBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: 'Extract visible Chinese subtitle text.',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            text: { type: 'string' },
          },
          required: ['text'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw) as { text?: string };
      return typeof parsed.text === 'string' ? parsed.text.trim() : '';
    } catch {
      return '';
    }
  },
};

export function deduplicateOcrFrames(
  results: OcrFrameResult[],
  intervalMs: number = 1000,
): SubtitleCue[] {
  const sorted = [...results].sort((a, b) => a.timestampMs - b.timestampMs);
  const cues: SubtitleCue[] = [];
  let activeText = '';
  let activeStartMs = 0;

  const flush = (endMs: number) => {
    if (!activeText) return;
    const safeEnd = Math.max(activeStartMs + 200, endMs);
    cues.push({
      id: cues.length + 1,
      startTime: msToSrtTimestamp(activeStartMs),
      endTime: msToSrtTimestamp(safeEnd),
      startMs: activeStartMs,
      endMs: safeEnd,
      zh: activeText,
    });
    activeText = '';
  };

  for (const frame of sorted) {
    const cleaned = frame.text.replace(/\s+/g, ' ').trim();
    if (cleaned === activeText) {
      continue;
    }

    if (activeText) {
      flush(frame.timestampMs);
    }

    if (cleaned) {
      activeText = cleaned;
      activeStartMs = Math.max(0, Math.round(frame.timestampMs));
    }
  }

  if (activeText) {
    const lastTs = sorted[sorted.length - 1]?.timestampMs ?? activeStartMs;
    flush(lastTs + Math.max(300, intervalMs));
  }

  return cues;
}

@Injectable()
export class HardsubOcrService {
  private readonly visionClient: OcrVisionClient;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(OCR_VISION_CLIENT) visionClient?: OcrVisionClient,
  ) {
    this.visionClient = visionClient ?? defaultVisionClient;
  }

  private resolveApiKey(byokApiKey?: string): string {
    const trimmed = byokApiKey?.trim();
    if (trimmed) return trimmed;
    const envKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    if (envKey) return envKey;
    throw new Error(
      'Missing Gemini API key for Hardsub OCR. Provide x-gemini-api-key or set GEMINI_API_KEY.',
    );
  }

  async extractFromFrames(params: {
    frames: OcrFrameInput[];
    intervalMs?: number;
    apiKey?: string;
    model?: string;
  }): Promise<SubtitleCue[]> {
    if (params.frames.length === 0) {
      return [];
    }

    const apiKey = this.resolveApiKey(params.apiKey);
    const model =
      params.model?.trim() ||
      this.configService.get<string>('GEMINI_MODEL')?.trim() ||
      DEFAULT_GEMINI_MODEL;

    const results: OcrFrameResult[] = [];
    for (const frame of params.frames) {
      const text = await withExponentialBackoff(
        () =>
          this.visionClient.extractText(
            apiKey,
            model,
            frame.imageBase64,
            frame.mimeType ?? 'image/jpeg',
          ),
        { maxRetries: 2, baseDelayMs: 5000 },
      );
      results.push({ timestampMs: frame.timestampMs, text });
    }

    return deduplicateOcrFrames(results, params.intervalMs ?? 1000);
  }
}
