import { describe, expect, it } from 'vitest';
import {
  convertTinyAsrWordsToWhisperWords,
  extractSpeechOnlyPcm,
  pickDetectedLanguageForBuSub,
  resolveTinyAsrModelSpec,
} from './tinyasr-utils';

describe('tinyasr-utils', () => {
  it('resolves official HuggingFace model specs for zh, vi, and en', () => {
    const zh = resolveTinyAsrModelSpec('zh');
    expect(zh.file).toBe('zh.tzf');
    expect(zh.defaultLangCode).toBe('zh-Hans');
    expect(zh.url).toContain('TelegramMessenger/TinyASR/resolve/main/models/zh.tzf.gz');

    const vi = resolveTinyAsrModelSpec('vi');
    expect(vi.file).toBe('vi.tzf');
    expect(vi.defaultLangCode).toBe('vi');

    const en = resolveTinyAsrModelSpec('en');
    expect(en.file).toBe('en-ru-uk.tzf');
    expect(en.defaultLangCode).toBe('en');
  });

  it('converts TinyASR word JSON into clean WhisperWord[], skips paragraph markers, and attaches joined/punctuation tokens', () => {
    const words = convertTinyAsrWordsToWhisperWords([
      { text: '大', start: 0.2, end: 0.4 },
      { text: '家', start: 0.4, end: 0.6 },
      { text: '好', start: 0.6, end: 0.8 },
      { text: '。', start: 0.8, end: 0.85, join: true },
      { text: '\n\n', start: 0.85, end: 0.85, join: true },
      { text: '你', start: 1.5, end: 1.7 },
      { text: '好', start: 1.7, end: 1.9 },
      { text: '！', start: 1.9, end: 1.95 },
    ]);

    expect(words).toHaveLength(5);
    expect(words[2]).toEqual({ word: '好。', start: 0.6, end: 0.85 });
    expect(words[3]).toEqual({ word: '你', start: 1.5, end: 1.7 });
    expect(words[4]).toEqual({ word: '好！', start: 1.7, end: 1.95 });
  });

  it('extracts active speech-only PCM frames while discarding dead silence for tinylid', () => {
    const sampleRate = 16000;
    const pcm = new Float32Array(sampleRate * 4); // 4 seconds total
    // Only fill seconds 1.0..2.0 with audible speech signal
    for (let i = sampleRate; i < sampleRate * 2; i++) {
      pcm[i] = 0.25 * Math.sin((2 * Math.PI * 500 * i) / sampleRate);
    }

    const speech = extractSpeechOnlyPcm(pcm, sampleRate);
    // Should retain ~1s of speech (+ up to 0.4s padding), much shorter than 4s total
    expect(speech.length).toBeGreaterThan(sampleRate * 0.9);
    expect(speech.length).toBeLessThan(sampleRate * 2.0);
  });

  it('maps tinylid probabilities to supported BuSub languages with safe fallback', () => {
    const pickedVi = pickDetectedLanguageForBuSub(
      ['en', 'zh', 'vi', 'fr'],
      new Float32Array([0.05, 0.1, 0.82, 0.03]),
    );
    expect(pickedVi).toEqual({ lang: 'vi', confidence: expect.closeTo(0.82, 2) });

    const pickedZh = pickDetectedLanguageForBuSub(
      ['en', 'zh', 'vi'],
      new Float32Array([0.05, 0.78, 0.17]),
    );
    expect(pickedZh).toEqual({ lang: 'zh', confidence: expect.closeTo(0.78, 2) });

    // Unknown/unsupported top language falls back safely to zh
    const fallback = pickDetectedLanguageForBuSub(
      ['fr', 'de'],
      new Float32Array([0.9, 0.1]),
    );
    expect(fallback.lang).toBe('zh');
  });
});
