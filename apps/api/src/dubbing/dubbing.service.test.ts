import { describe, expect, it, vi } from 'vitest';
import { DubbingService, type TtsEngine } from './dubbing.service';

describe('DubbingService', () => {
  it('strips keyword highlight asterisks and calls TTS engine with normalized rate', async () => {
    const mockEngine: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('fake-mp3-data')),
    };

    const service = new DubbingService(mockEngine);
    const result = await service.synthesizeText({
      text: 'Sư tôn, hãy *cẩn thận*!',
      voice: 'vi-VN-NamMinhNeural',
      ratePercent: 15,
    });

    expect(mockEngine.synthesizeMp3).toHaveBeenCalledWith(
      'Sư tôn, hãy cẩn thận!',
      'vi-VN-NamMinhNeural',
      '+15%',
    );
    expect(result.voice).toBe('vi-VN-NamMinhNeural');
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.buffer.toString()).toBe('fake-mp3-data');
  });

  it('defaults to HoaiMy voice for unknown voice IDs and rejects empty text', async () => {
    const mockEngine: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('ok')),
    };
    const service = new DubbingService(mockEngine);

    const res = await service.synthesizeText({
      text: 'Xin chào',
      voice: 'unknown-voice',
    });
    expect(res.voice).toBe('vi-VN-HoaiMyNeural');

    await expect(service.synthesizeText({ text: '   ' })).rejects.toThrow(/empty/i);
  });
});
