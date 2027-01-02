import { describe, expect, it } from 'vitest';
import {
  buildTranslationChunks,
  getContextSlice,
  isSuspectedIdShift,
  mergeChunkTranslations,
  stripTrailingSubtitlePunctuation,
} from './chunk-planner';
import type { SubtitleCue } from './subtitle.types';

function createCues(count: number): SubtitleCue[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = idx + 1;
    const sec = String(idx % 60).padStart(2, '0');
    return {
      id,
      startTime: `00:00:${sec},000`,
      endTime: `00:00:${sec},900`,
      startMs: idx * 1000,
      endMs: idx * 1000 + 900,
      zh: `第${id}句台词`,
    };
  });
}

describe('chunk-planner', () => {
  it('splits cues into chunks of default size 40 with only id and zh (no timestamps)', () => {
    const cues = createCues(85);
    const chunks = buildTranslationChunks(cues);

    expect(chunks).toHaveLength(3);
    expect(chunks[0]?.items).toHaveLength(40);
    expect(chunks[1]?.items).toHaveLength(40);
    expect(chunks[2]?.items).toHaveLength(5);

    const firstItem = chunks[0]?.items[0];
    expect(firstItem).toEqual({ id: 1, zh: '第1句台词' });
    expect(Object.keys(firstItem ?? {})).toEqual(['id', 'zh']);
    expect(JSON.stringify(chunks)).not.toContain('-->');
    expect(JSON.stringify(chunks)).not.toContain('startTime');
  });

  it('extracts up to 5 preceding translated lines as read-only context', () => {
    const cues = createCues(10);
    const translated = new Map<number, string>([
      [1, 'Câu 1'],
      [2, 'Câu 2'],
      [3, 'Câu 3'],
      [4, 'Câu 4'],
      [5, 'Câu 5'],
      [6, 'Câu 6'],
      [7, 'Câu 7'],
    ]);

    const context = getContextSlice(cues, 7, 5, translated);

    expect(context).toEqual([
      { id: 3, zh: '第3句台词', vi: 'Câu 3' },
      { id: 4, zh: '第4句台词', vi: 'Câu 4' },
      { id: 5, zh: '第5句台词', vi: 'Câu 5' },
      { id: 6, zh: '第6句台词', vi: 'Câu 6' },
      { id: 7, zh: '第7句台词', vi: 'Câu 7' },
    ]);
  });

  it('merges valid translations and reports missing IDs while ignoring unknown IDs', () => {
    const result = mergeChunkTranslations(
      [
        { id: 1, zh: '你好' },
        { id: 2, zh: '师尊' },
        { id: 3, zh: '再见' },
      ],
      [
        { id: 1, vi: 'Xin chào' },
        { id: 1, vi: 'Trùng id (bỏ qua)' },
        { id: 3, vi: '  Tạm biệt  ' },
        { id: 99, vi: 'Id lạ (bỏ qua)' },
      ],
    );

    expect(result.translated.get(1)).toBe('Xin chào');
    expect(result.translated.get(3)).toBe('Tạm biệt');
    expect(result.translated.has(99)).toBe(false);
    expect(result.missingIds).toEqual([2]);
  });

  it('treats blank translation strings as missing', () => {
    const result = mergeChunkTranslations(
      [{ id: 1, zh: '你好' }],
      [{ id: 1, vi: '   ' }],
    );

    expect(result.missingIds).toEqual([1]);
    expect(result.translated.size).toBe(0);
  });

  it('strips trailing commas and single periods while keeping ?, !, and ellipses', () => {
    expect(stripTrailingSubtitlePunctuation('Chào bạn,')).toBe('Chào bạn');
    expect(stripTrailingSubtitlePunctuation('Tôi về rồi.')).toBe('Tôi về rồi');
    expect(stripTrailingSubtitlePunctuation('Dòng 1,\nDòng 2。')).toBe('Dòng 1\nDòng 2');
    expect(stripTrailingSubtitlePunctuation('Thật sao?')).toBe('Thật sao?');
    expect(stripTrailingSubtitlePunctuation('Chạy mau!')).toBe('Chạy mau!');
    expect(stripTrailingSubtitlePunctuation('Khoan đã...')).toBe('Khoan đã...');
  });

  it('detects suspected ID-shift when model collapses lines and leaves a contiguous missing tail', () => {
    const expected = Array.from({ length: 12 }, (_, idx) => ({
      id: idx + 1,
      zh: `第${idx + 1}句`,
    }));

    // Model merged 3 earlier pairs and shifted ids upward -> only returned ids 1..9, tail 10..12 missing!
    const shiftedOutputs = Array.from({ length: 9 }, (_, idx) => ({
      id: idx + 1,
      vi: `Shifted_${idx + 1}`,
    }));
    expect(isSuspectedIdShift(expected, shiftedOutputs)).toBe(true);

    // Legitimate single middle omission (id 5 missing, tail intact) -> NOT an ID shift
    const singleMiddleOmit = expected
      .filter((item) => item.id !== 5)
      .map((item) => ({ id: item.id, vi: `OK_${item.id}` }));
    expect(isSuspectedIdShift(expected, singleMiddleOmit)).toBe(false);

    // Complete 1-to-1 match -> NOT an ID shift
    const perfect = expected.map((item) => ({ id: item.id, vi: `OK_${item.id}` }));
    expect(isSuspectedIdShift(expected, perfect)).toBe(false);
  });
});
