import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { GenAiClientFactory } from './gemini-translator.service';
import type { SubtitleCue } from './subtitle.types';
import { YoutubeMetadataService } from './youtube-metadata.service';

function makeConfig(env: Record<string, string | undefined> = {}): ConfigService {
  return {
    get: <T = string>(key: string): T | undefined => env[key] as T | undefined,
  } as unknown as ConfigService;
}

const SAMPLE_CUES: SubtitleCue[] = [
  {
    id: 1,
    startTime: '00:00:00,000',
    endTime: '00:00:03,000',
    startMs: 0,
    endMs: 3000,
    zh: '为什么每天早上喝温水这么重要',
    vi: 'Tại sao uống một cốc nước ấm mỗi sáng lại quan trọng đến vậy',
  },
  {
    id: 2,
    startTime: '00:00:03,000',
    endTime: '00:00:07,000',
    startMs: 3000,
    endMs: 7000,
    zh: '其实身体一夜代谢后会缺水',
    vi: 'Sau một đêm trao đổi chất, cơ thể bạn mất rất nhiều nước',
  },
];

describe('YoutubeMetadataService', () => {
  it('generates normalized Vietnamese YouTube titles, description, hashtags and tags without sending timestamps', async () => {
    const createMock = vi.fn().mockResolvedValue({
      output_text: JSON.stringify({
        titles: [
          'Điều kỳ diệu xảy ra khi uống nước ấm mỗi sáng!',
          'Đừng bỏ qua thói quen uống nước ấm ngay khi thức dậy',
          'Điều kỳ diệu xảy ra khi uống nước ấm mỗi sáng!',
        ],
        description:
          'Uống một ly nước ấm vào buổi sáng giúp đánh thức hệ tiêu hóa và bù nước nhanh chóng.\n\nBạn có duy trì thói quen này mỗi ngày không? Bình luận bên dưới nhé!',
        hashtags: ['suckhoe', '#nuoc am', '#meohay'],
        tags: ['#uống nước ấm', 'sức khỏe buổi sáng', 'mẹo sống khỏe'],
      }),
    });

    const fakeFactory = vi.fn(
      (): ReturnType<GenAiClientFactory> => ({
        interactions: { create: createMock },
      }),
    );

    const service = new YoutubeMetadataService(
      makeConfig({ GEMINI_API_KEY: 'server-key' }),
      fakeFactory,
    );

    const result = await service.generateMetadata(SAMPLE_CUES, {
      format: 'shorts',
      tone: 'educational',
      apiKey: 'byok-key',
      retryBaseDelayMs: 5,
    });

    expect(fakeFactory).toHaveBeenCalledWith('byok-key');
    const requestPayload = createMock.mock.calls[0]?.[0] as { input: string };
    expect(requestPayload.input).not.toContain('00:00:00,000');
    expect(requestPayload.input).toContain('uống một cốc nước ấm');

    expect(result.titles).toHaveLength(2);
    expect(result.hashtags[0]).toBe('#shorts');
    expect(result.hashtags).toContain('#suckhoe');
    expect(result.hashtags).toContain('#nuocam');
    expect(result.tags).toEqual([
      'uống nước ấm',
      'sức khỏe buổi sáng',
      'mẹo sống khỏe',
    ]);
    expect(result.format).toBe('shorts');
    expect(result.tone).toBe('educational');
  });

  it('rejects projects with no subtitle text', async () => {
    const service = new YoutubeMetadataService(
      makeConfig({ GEMINI_API_KEY: 'server-key' }),
    );

    await expect(service.generateMetadata([])).rejects.toThrow(/chưa có nội dung/i);
  });

  it('generates American English YouTube SEO metadata when targetLanguage is en-US', async () => {
    const createMock = vi.fn().mockResolvedValue({
      output_text: JSON.stringify({
        titles: ['Why Warm Water Every Morning Changes Everything!'],
        description: 'Drinking warm water right after waking up helps rehydrate your body fast.',
        hashtags: ['health', 'morningroutine'],
        tags: ['warm water benefits', 'morning routine'],
      }),
    });

    const service = new YoutubeMetadataService(
      makeConfig({ GEMINI_API_KEY: 'server-key' }),
      () => ({ interactions: { create: createMock } }),
    );

    const res = await service.generateMetadata(SAMPLE_CUES, {
      format: 'shorts',
      tone: 'curiosity',
      targetLanguage: 'en-US',
      retryBaseDelayMs: 5,
    });

    const req = createMock.mock.calls[0]?.[0] as { system_instruction: string };
    expect(req.system_instruction).toMatch(/American English|en-US/i);
    expect(res.titles[0]).toContain('Warm Water');
    expect(res.hashtags[0]).toBe('#shorts');
  });
});
