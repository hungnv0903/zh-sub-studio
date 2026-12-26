import { describe, expect, it, vi } from 'vitest';
import {
  DubbingService,
  sanitizeTtsText,
  splitGoogleTtsChunks,
  type GoogleTtsEngine,
  type TtsEngine,
} from './dubbing.service';

describe('DubbingService', () => {
  const mockGoogle: GoogleTtsEngine = {
    synthesizeMp3: vi.fn(async () => Buffer.from('google-mp3')),
  };

  it('strips keyword highlight asterisks & XML chars and passes rate/pitch to TTS engine', async () => {
    const mockEngine: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('fake-mp3-data')),
    };

    const service = new DubbingService(mockEngine, mockGoogle);
    const result = await service.synthesizeText({
      text: 'Sư tôn, hãy *cẩn thận* <ngay>!',
      voice: 'vi-VN-NamMinhNeural',
      ratePercent: 15,
      pitchHz: -6,
    });

    expect(mockEngine.synthesizeMp3).toHaveBeenCalledWith(
      'Sư tôn, hãy cẩn thận ngay !',
      {
        voice: 'vi-VN-NamMinhNeural',
        rate: '+15%',
        pitch: '-6Hz',
      },
    );
    expect(result.voice).toBe('vi-VN-NamMinhNeural');
    expect(result.presetId).toBe('namminh_warm');
    expect(result.provider).toBe('edge');
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.buffer.toString()).toBe('fake-mp3-data');
  });

  it('resolves Creator voice presets with default rate and pitch', async () => {
    const mockEngine: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('ok')),
    };
    const service = new DubbingService(mockEngine, mockGoogle);

    const res = await service.synthesizeText({
      text: 'Xin chào mọi người',
      voice: 'hoaimy_review',
    });

    expect(mockEngine.synthesizeMp3).toHaveBeenCalledWith('Xin chào mọi người', {
      voice: 'vi-VN-HoaiMyNeural',
      rate: '+10%',
      pitch: '+6Hz',
    });
    expect(res.presetId).toBe('hoaimy_review');
    expect(res.provider).toBe('edge');
  });

  it('uses Google TTS directly for google_vi_female preset and splits long text safely', async () => {
    const mockEdge: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('edge')),
    };
    const googleSpy: GoogleTtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('google-fast-mp3')),
    };
    const service = new DubbingService(mockEdge, googleSpy);

    const res = await service.synthesizeText({
      text: 'Giọng đọc ổn định siêu nhanh',
      voice: 'google_vi_female',
    });

    expect(mockEdge.synthesizeMp3).not.toHaveBeenCalled();
    expect(googleSpy.synthesizeMp3).toHaveBeenCalledWith('Giọng đọc ổn định siêu nhanh');
    expect(res.provider).toBe('google');
    expect(res.buffer.toString()).toBe('google-fast-mp3');

    const chunks = splitGoogleTtsChunks('Một hai ba bốn năm sáu bảy tám chín mười', 18);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 18)).toBe(true);
  });

  it('defaults to HoaiMy natural preset for unknown voice IDs and rejects empty text', async () => {
    const mockEngine: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('ok')),
    };
    const service = new DubbingService(mockEngine, mockGoogle);

    const res = await service.synthesizeText({
      text: 'Xin chào',
      voice: 'unknown-voice',
    });
    expect(res.voice).toBe('vi-VN-HoaiMyNeural');
    expect(res.presetId).toBe('hoaimy_natural');

    await expect(service.synthesizeText({ text: '   ' })).rejects.toThrow(/empty/i);
    expect(sanitizeTtsText('  *Xin* & chào  ')).toBe('Xin chào');
  });

  it('retries transient Edge-TTS errors up to 5 attempts before succeeding with exact voice', async () => {
    const synthMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('no turn.end received'))
      .mockRejectedValueOnce(new Error('no turn.end received'))
      .mockRejectedValueOnce(new Error('socket reset'))
      .mockResolvedValueOnce(Buffer.from('recovered-namminh-mp3'));

    const googleSpy: GoogleTtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('should-not-use-google')),
    };

    const service = new DubbingService({ synthesizeMp3: synthMock }, googleSpy);
    const res = await service.synthesizeText({
      text: 'Thử lại thành công giữ đúng giọng Nam Minh',
      voice: 'namminh_warm',
      allowFallback: false,
    });

    expect(synthMock).toHaveBeenCalledTimes(4);
    expect(googleSpy.synthesizeMp3).not.toHaveBeenCalled();
    expect(res.provider).toBe('edge');
    expect(res.voice).toBe('vi-VN-NamMinhNeural');
    expect(res.buffer.toString()).toBe('recovered-namminh-mp3');
  });

  it('never falls back to Google TTS when allowFallback is false even after repeated failures', async () => {
    const failingEdge: TtsEngine = {
      synthesizeMp3: vi.fn().mockRejectedValue(new Error('no turn.end received')),
    };
    const googleSpy: GoogleTtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('google-mp3')),
    };

    const service = new DubbingService(failingEdge, googleSpy);
    await expect(
      service.synthesizeText({
        text: 'Hoài My lỗi tạm',
        voice: 'hoaimy_natural',
        allowFallback: false,
      }),
    ).rejects.toThrow(/no turn\.end received/i);

    await expect(
      service.synthesizeText({
        text: 'Nam Minh vẫn gọi Edge',
        voice: 'namminh_warm',
        allowFallback: false,
      }),
    ).rejects.toThrow(/no turn\.end received/i);

    expect(googleSpy.synthesizeMp3).not.toHaveBeenCalled();
    expect(failingEdge.synthesizeMp3).toHaveBeenCalledTimes(10);
  });

  it('falls back to free Google TTS when Edge-TTS fails all retries unless disabled', async () => {
    const failingEdge: TtsEngine = {
      synthesizeMp3: vi.fn().mockRejectedValue(new Error('no turn.end received')),
    };
    const fallbackGoogle: GoogleTtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('fallback-ok')),
    };

    const service = new DubbingService(failingEdge, fallbackGoogle);
    const res = await service.synthesizeText({ text: 'Câu cần dự phòng' });
    expect(res.provider).toBe('google-fallback');
    expect(res.buffer.toString()).toBe('fallback-ok');

    await expect(
      service.synthesizeText({ text: 'Không dự phòng', allowFallback: false }),
    ).rejects.toThrow(/no turn\.end received/i);
  });
});
