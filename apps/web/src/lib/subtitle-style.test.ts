import { describe, expect, it } from 'vitest';
import { getVoicesForProject } from './subtitle-style';

describe('getVoicesForProject', () => {
  it('returns ONLY Vietnamese voices when targetLanguage is vi', () => {
    const voices = getVoicesForProject('zh', 'vi');
    expect(voices.length).toBeGreaterThan(0);
    expect(voices.every((v) => v.locale === 'vi-VN')).toBe(true);
  });

  it('returns ONLY US English voices when targetLanguage is en-US', () => {
    const voices = getVoicesForProject('zh', 'en-US');
    expect(voices.length).toBeGreaterThan(0);
    expect(voices.every((v) => v.locale === 'en-US')).toBe(true);
  });

  it('matches sourceLanguage in Auto-Caption (targetLanguage = none) mode', () => {
    const viAuto = getVoicesForProject('vi', 'none');
    expect(viAuto.every((v) => v.locale === 'vi-VN')).toBe(true);

    const enAuto = getVoicesForProject('en', 'none');
    expect(enAuto.every((v) => v.locale === 'en-US')).toBe(true);
  });
});
