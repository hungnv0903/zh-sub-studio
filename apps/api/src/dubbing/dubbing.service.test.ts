import { describe, expect, it, vi } from 'vitest';
import {
  DubbingService,
  buildAzureSsml,
  sanitizeTtsText,
  splitGoogleTtsChunks,
  type AzureTtsEngine,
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

  it('prefers Microsoft Azure Speech REST API when configured and falls back to Edge-TTS on error', async () => {
    const ssml = buildAzureSsml('Xin chào <BuSub> & bạn', {
      voice: 'vi-VN-HoaiMyNeural',
      rate: '+5%',
      pitch: '+0Hz',
    });
    expect(ssml).toContain('vi-VN-HoaiMyNeural');
    expect(ssml).toContain('&lt;BuSub&gt; &amp; bạn');

    const mockEdge: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('edge-backup-mp3')),
    };
    const mockAzure: AzureTtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('azure-official-mp3')),
    };

    const service = new DubbingService(mockEdge, mockGoogle, mockAzure);
    const azureRes = await service.synthesizeText({
      text: 'Xin chào từ Azure',
      voice: 'hoaimy_natural',
      azureKey: 'test-key-only',
      azureRegion: 'southeastasia',
      allowFallback: false,
    });

    expect(azureRes.provider).toBe('azure');
    expect(azureRes.buffer.toString()).toBe('azure-official-mp3');
    expect(mockAzure.synthesizeMp3).toHaveBeenCalledTimes(1);
    expect(mockEdge.synthesizeMp3).not.toHaveBeenCalled();

    // If Azure fails transiently, fall through to Edge-TTS (same Hoài My voice, never Chị Google)
    const failingAzure: AzureTtsEngine = {
      synthesizeMp3: vi.fn().mockRejectedValue(new Error('Azure timeout')),
    };
    const fallbackService = new DubbingService(
      mockEdge,
      mockGoogle,
      failingAzure,
    );
    const edgeRes = await fallbackService.synthesizeText({
      text: 'Dự phòng Edge giữ đúng giọng',
      voice: 'hoaimy_natural',
      azureKey: 'test-key-only',
      azureRegion: 'southeastasia',
      allowFallback: false,
    });
    expect(edgeRes.provider).toBe('edge');
    expect(edgeRes.buffer.toString()).toBe('edge-backup-mp3');
  });

  it('supports US English (en-US) voice presets with en-US SSML locale for Azure/Edge TTS', async () => {
    const enSsml = buildAzureSsml('Hello America!', {
      voice: 'en-US-GuyNeural',
      rate: '+0%',
      pitch: '+0Hz',
      locale: 'en-US',
    });
    expect(enSsml).toContain("xml:lang='en-US'");
    expect(enSsml).toContain('en-US-GuyNeural');

    const mockEngine: TtsEngine = {
      synthesizeMp3: vi.fn(async () => Buffer.from('en-us-mp3')),
    };
    const service = new DubbingService(mockEngine, mockGoogle);
    const voices = service.listVoices();
    expect(voices.some((v) => v.id === 'en_us_jenny' && v.locale === 'en-US')).toBe(true);
    expect(voices.some((v) => v.id === 'en_us_guy' && v.locale === 'en-US')).toBe(true);

    const res = await service.synthesizeText({
      text: 'This is insane!',
      voice: 'en_us_aria',
      allowFallback: false,
    });
    expect(res.voice).toBe('en-US-AriaNeural');
    expect(res.presetId).toBe('en_us_aria');
  });
});
