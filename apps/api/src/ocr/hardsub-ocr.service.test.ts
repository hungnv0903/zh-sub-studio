import { describe, expect, it, vi } from 'vitest';
import {
  deduplicateOcrFrames,
  HardsubOcrService,
  type OcrVisionClient,
} from './hardsub-ocr.service';
import { ConfigService } from '@nestjs/config';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string, defaultValue?: unknown) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

describe('deduplicateOcrFrames', () => {
  it('merges consecutive identical OCR lines into SubtitleCue ranges and skips blanks', () => {
    const cues = deduplicateOcrFrames(
      [
        { timestampMs: 0, text: '' },
        { timestampMs: 1000, text: '师尊，您回来了！' },
        { timestampMs: 2000, text: '师尊，您回来了！' },
        { timestampMs: 3000, text: '我们走吧。' },
        { timestampMs: 4000, text: '' },
      ],
      1000,
    );

    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      id: 1,
      startMs: 1000,
      endMs: 3000,
      zh: '师尊，您回来了！',
    });
    expect(cues[1]).toMatchObject({
      id: 2,
      startMs: 3000,
      endMs: 4000,
      zh: '我们走吧。',
    });
  });

  it('extends last active cue by intervalMs when video ends with text visible', () => {
    const cues = deduplicateOcrFrames(
      [{ timestampMs: 5000, text: '再见' }],
      1500,
    );

    expect(cues).toHaveLength(1);
    expect(cues[0]?.startMs).toBe(5000);
    expect(cues[0]?.endMs).toBe(6500);
  });
});

describe('HardsubOcrService', () => {
  it('sends cropped base64 frames to Gemini Vision and deduplicates results', async () => {
    const mockClient: OcrVisionClient = {
      extractText: vi.fn(async (_apiKey, _model, base64Jpeg) => {
        if (base64Jpeg.includes('frame1') || base64Jpeg.includes('frame2')) {
          return '你好世界';
        }
        return '';
      }),
    };

    const service = new HardsubOcrService(
      makeConfig({ GEMINI_API_KEY: 'env-key' }),
      mockClient,
    );

    const cues = await service.extractFromFrames({
      frames: [
        { timestampMs: 1000, imageBase64: 'frame1-data' },
        { timestampMs: 2000, imageBase64: 'frame2-data' },
        { timestampMs: 3000, imageBase64: 'frame3-empty' },
      ],
      intervalMs: 1000,
      apiKey: 'byok-gemini',
    });

    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({
      id: 1,
      startMs: 1000,
      endMs: 3000,
      zh: '你好世界',
    });
  });
});
