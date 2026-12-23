import { describe, expect, it } from 'vitest';
import {
  groupGeminiWordsIntoCues,
  parseOffsetMs,
  sliceUtf8Bytes,
} from './gemini-asr-fallback';

describe('gemini-asr-fallback', () => {
  it('parses duration offset strings into milliseconds', () => {
    expect(parseOffsetMs('1.5s')).toBe(1500);
    expect(parseOffsetMs('0.250s')).toBe(250);
    expect(parseOffsetMs('12s')).toBe(12000);
    expect(parseOffsetMs(undefined)).toBe(0);
  });

  it('slices UTF-8 byte offsets safely for Chinese characters', () => {
    const text = '你好世界'; // Each Hanzi is 3 bytes in UTF-8
    expect(sliceUtf8Bytes(text, 0, 6)).toBe('你好');
    expect(sliceUtf8Bytes(text, 6, 12)).toBe('世界');
  });

  it('groups word-level timestamps into cues on punctuation or pause > 700ms', () => {
    const fullText = '你好。我们走吧';
    const cues = groupGeminiWordsIntoCues(fullText, [
      { start_index: 0, end_index: 6, start_offset: '0.2s', end_offset: '0.8s' },
      { start_index: 6, end_index: 9, start_offset: '0.8s', end_offset: '1.0s' },
      { start_index: 9, end_index: 15, start_offset: '1.1s', end_offset: '1.7s' },
      { start_index: 15, end_index: 21, start_offset: '2.6s', end_offset: '3.2s' },
    ]);

    expect(cues).toHaveLength(3);
    expect(cues[0]).toMatchObject({ id: 1, startMs: 200, endMs: 1000, zh: '你好。' });
    expect(cues[1]).toMatchObject({ id: 2, startMs: 1100, endMs: 1700, zh: '我们' });
    expect(cues[2]).toMatchObject({ id: 3, startMs: 2600, endMs: 3200, zh: '走吧' });
  });

  it('falls back to a single cue when word_info is absent but text exists', () => {
    const cues = groupGeminiWordsIntoCues('大家好，欢迎来到频道。', []);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.zh).toBe('大家好，欢迎来到频道。');
  });
});
