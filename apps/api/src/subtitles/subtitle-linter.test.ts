import { describe, expect, it } from 'vitest';
import { lintSubtitles } from './subtitle-linter';
import type { SubtitleCue } from './subtitle.types';

function makeCue(overrides: Partial<SubtitleCue> & { id: number }): SubtitleCue {
  return {
    startTime: '00:00:01,000',
    endTime: '00:00:04,000',
    startMs: 1000,
    endMs: 4000,
    zh: '你好',
    vi: 'Xin chào',
    ...overrides,
  };
}

describe('subtitle-linter', () => {
  it('returns no issues for clean Vietnamese subtitles within limits', () => {
    const cues: SubtitleCue[] = [
      makeCue({ id: 1, startMs: 1000, endMs: 3000, vi: 'Sư tôn, người về rồi.' }),
      makeCue({ id: 2, startMs: 3000, endMs: 6000, vi: 'Ừ, vào trong nói chuyện.' }),
    ];

    expect(lintSubtitles(cues)).toEqual([]);
  });

  it('flags lines exceeding 42 characters', () => {
    const longLine = 'Câu phụ đề tiếng Việt này quá dài vượt mức 42 ký tự quy định.';
    const issues = lintSubtitles([
      makeCue({ id: 1, startMs: 0, endMs: 10000, vi: longLine }),
    ]);

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      cueId: 1,
      code: 'LINE_TOO_LONG',
      severity: 'warning',
      limit: 42,
    });
  });

  it('checks each line separately for multiline subtitles', () => {
    const cues = [
      makeCue({
        id: 1,
        startMs: 0,
        endMs: 10000,
        vi: 'Dòng một ngắn gọn vừa phải\nDòng hai cũng ngắn gọn vừa phải',
      }),
    ];

    expect(lintSubtitles(cues)).toEqual([]);
  });

  it('flags CPS exceeding 20 characters per second', () => {
    const cues = [
      makeCue({
        id: 2,
        startMs: 1000,
        endMs: 2000,
        vi: 'Bạn nói thật là quá nhanh rồi đấy!',
      }),
    ];

    const issues = lintSubtitles(cues);
    expect(issues.some((i) => i.code === 'CPS_TOO_HIGH' && i.cueId === 2)).toBe(true);
  });

  it('flags overlapping timestamps across adjacent cues', () => {
    const cues = [
      makeCue({ id: 1, startMs: 1000, endMs: 3500, vi: 'Câu thứ nhất' }),
      makeCue({ id: 2, startMs: 3000, endMs: 5000, vi: 'Câu thứ hai' }),
    ];

    const issues = lintSubtitles(cues);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      cueId: 2,
      code: 'TIMESTAMP_OVERLAP',
      severity: 'error',
    });
  });

  it('flags untranslated Hanzi characters remaining in Vietnamese text', () => {
    const cues = [
      makeCue({
        id: 3,
        startMs: 1000,
        endMs: 5000,
        vi: 'Sư tôn đang dùng 灵力 để chữa thương.',
      }),
    ];

    const issues = lintSubtitles(cues);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      cueId: 3,
      code: 'UNTRANSLATED_HANZI',
      severity: 'error',
    });
  });

  it('supports custom maxLineLength and maxCps limits', () => {
    const cues = [
      makeCue({ id: 1, startMs: 0, endMs: 2000, vi: 'Ngắn nhưng test custom limit' }),
    ];

    const issues = lintSubtitles(cues, { maxLineLength: 10, maxCps: 5 });
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('LINE_TOO_LONG');
    expect(codes).toContain('CPS_TOO_HIGH');
  });

  it('skips text-based rules when vi is not translated yet, still checking overlap', () => {
    const cues = [
      makeCue({ id: 1, startMs: 1000, endMs: 4000, zh: '你好', vi: undefined }),
      makeCue({ id: 2, startMs: 3500, endMs: 6000, zh: '再见', vi: undefined }),
    ];

    const issues = lintSubtitles(cues);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.code).toBe('TIMESTAMP_OVERLAP');
  });

  it('ignores disabled cues for all lint rules including overlaps', () => {
    const cues = [
      makeCue({ id: 1, startMs: 1000, endMs: 4000, vi: 'Câu một hợp lệ' }),
      makeCue({
        id: 2,
        startMs: 2000,
        endMs: 2500,
        vi: 'Dòng này có 汉字 và dài quá 42 ký tự nhưng đã bị vô hiệu hóa hoàn toàn',
        disabled: true,
      }),
      makeCue({ id: 3, startMs: 4000, endMs: 7000, vi: 'Câu ba hợp lệ' }),
    ];

    expect(lintSubtitles(cues)).toEqual([]);
  });

  it('skips UNTRANSLATED_HANZI when allowHanzi is true (same-language Chinese auto-caption)', () => {
    const cues = [
      makeCue({
        id: 1,
        startMs: 1000,
        endMs: 4000,
        zh: '师尊，您回来了！',
        vi: '师尊，您回来了！',
      }),
    ];

    expect(lintSubtitles(cues, { allowHanzi: true })).toEqual([]);
    expect(lintSubtitles(cues, { allowHanzi: false })).toHaveLength(1);
  });

  it('handles legacy cues where vi is null or zh is empty string without throwing', () => {
    const cues = [
      makeCue({
        id: 1,
        startMs: 1000,
        endMs: 3000,
        zh: '',
        vi: null as unknown as string,
      }),
      makeCue({
        id: 2,
        startMs: 3000,
        endMs: 5000,
        zh: '',
        vi: 'Dòng thêm thủ công',
      }),
    ];

    expect(() => lintSubtitles(cues)).not.toThrow();
    expect(lintSubtitles(cues)).toEqual([]);
  });
});
