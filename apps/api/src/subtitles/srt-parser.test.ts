import iconv from 'iconv-lite';
import { describe, expect, it } from 'vitest';
import {
  buildSrt,
  decodeSubtitleBuffer,
  parseSrt,
  parseSrtBuffer,
  stripSubtitleTags,
} from './srt-parser';

describe('srt-parser', () => {
  describe('stripSubtitleTags', () => {
    it('strips HTML formatting tags and ASS override tags', () => {
      const input = '{\\an8}{\\pos(320,50)}<font color="#ff0000"><b>你好</b></font>\\N<i>世界</i>';
      expect(stripSubtitleTags(input)).toBe('你好\n世界');
    });

    it('normalizes extra spaces around tags while preserving line breaks', () => {
      const input = '{\\c&H00FFFF&}  师尊   请留步  \n  <u>弟子</u> 告退  ';
      expect(stripSubtitleTags(input)).toBe('师尊 请留步\n弟子 告退');
    });
  });

  describe('decodeSubtitleBuffer', () => {
    it('decodes UTF-8 with BOM and strips BOM character', () => {
      const content = '1\n00:00:01,000 --> 00:00:03,000\n你好世界\n';
      const bomBuffer = Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(content, 'utf8'),
      ]);

      const decoded = decodeSubtitleBuffer(bomBuffer);

      expect(decoded.encoding.toLowerCase()).toContain('utf-8');
      expect(decoded.text.startsWith('\uFEFF')).toBe(false);
      expect(decoded.text).toContain('你好世界');
    });

    it('decodes GBK / GB2312 Simplified Chinese buffers accurately', () => {
      const content =
        '1\r\n00:00:01,000 --> 00:00:03,500\r\n今天天气真好，我们一起去修炼吧。\r\n\r\n' +
        '2\r\n00:00:04,000 --> 00:00:06,200\r\n师尊已经突破金丹期了，宗门上下都很高兴。\r\n';
      const gbkBuffer = iconv.encode(content, 'gbk');

      const decoded = decodeSubtitleBuffer(gbkBuffer);

      expect(decoded.text).toContain('今天天气真好，我们一起去修炼吧。');
      expect(decoded.text).toContain('师尊已经突破金丹期了');
    });

    it('decodes Big5 Traditional Chinese buffers accurately', () => {
      const content =
        '1\r\n00:00:01,000 --> 00:00:03,500\r\n我們今天要去參加門派大會，請師兄多多指教。\r\n\r\n' +
        '2\r\n00:00:04,000 --> 00:00:06,200\r\n這把寶劍已經塵封百年，終於重見天日了。\r\n';
      const big5Buffer = iconv.encode(content, 'big5');

      const decoded = decodeSubtitleBuffer(big5Buffer);

      expect(decoded.text).toContain('我們今天要去參加門派大會');
      expect(decoded.text).toContain('這把寶劍已經塵封百年');
    });
  });

  describe('parseSrt & parseSrtBuffer', () => {
    it('parses CRLF, LF, multiline cues, and strips stray tags', () => {
      const raw = [
        '\uFEFF1',
        '00:00:01,250 --> 00:00:03,750',
        '{\\an8}<font color="#fff">第一行</font>',
        '<i>第二行</i>',
        '',
        '2',
        '00:01:02,000 --> 00:01:05,500',
        '师尊，快走！',
        '',
      ].join('\r\n');

      const cues = parseSrt(raw);

      expect(cues).toHaveLength(2);
      expect(cues[0]).toEqual({
        id: 1,
        startTime: '00:00:01,250',
        endTime: '00:00:03,750',
        startMs: 1250,
        endMs: 3750,
        zh: '第一行\n第二行',
      });
      expect(cues[1]).toEqual({
        id: 2,
        startTime: '00:01:02,000',
        endTime: '00:01:05,500',
        startMs: 62000,
        endMs: 65500,
        zh: '师尊，快走！',
      });
    });

    it('ignores blank blocks and preserves sequential ids from malformed blocks', () => {
      const raw = '\n\n3\n00:00:05,000 --> 00:00:07,000\n测试字幕\n\n\n';
      const cues = parseSrt(raw);

      expect(cues).toHaveLength(1);
      expect(cues[0]?.id).toBe(3);
      expect(cues[0]?.zh).toBe('测试字幕');
    });

    it('parses a GBK buffer directly and reports detected encoding', () => {
      const raw =
        '1\n00:00:01,000 --> 00:00:04,000\n听说魔教教主今晚要进攻青云山。\n\n' +
        '2\n00:00:04,500 --> 00:00:07,500\n大家做好准备，千万不要掉以轻心。\n';
      const result = parseSrtBuffer(iconv.encode(raw, 'gbk'));

      expect(result.cues).toHaveLength(2);
      expect(result.cues[0]?.zh).toBe('听说魔教教主今晚要进攻青云山。');
      expect(result.encoding.length).toBeGreaterThan(0);
    });

    it('throws on invalid SRT timestamp line', () => {
      const bad = '1\n00:00:01 --> bad\n你好\n';
      expect(() => parseSrt(bad)).toThrow(/timestamp/i);
    });
  });

  describe('buildSrt', () => {
    it('builds SRT using Vietnamese text when available, falling back to zh', () => {
      const srt = buildSrt([
        {
          id: 1,
          startTime: '00:00:01,000',
          endTime: '00:00:03,000',
          startMs: 1000,
          endMs: 3000,
          zh: '你好',
          vi: 'Xin chào',
        },
        {
          id: 2,
          startTime: '00:00:03,500',
          endTime: '00:00:05,000',
          startMs: 3500,
          endMs: 5000,
          zh: '再见',
        },
      ]);

      expect(srt).toBe(
        [
          '1',
          '00:00:01,000 --> 00:00:03,000',
          'Xin chào',
          '',
          '2',
          '00:00:03,500 --> 00:00:05,000',
          '再见',
          '',
        ].join('\n'),
      );
    });

    it('preserves exact timestamps during parse -> build round-trip', () => {
      const original = [
        '1',
        '00:01:02,045 --> 00:01:04,999',
        'Xin chào mọi người',
        '',
        '2',
        '00:01:05,100 --> 00:01:08,200',
        'Dòng một',
        'Dòng hai',
        '',
      ].join('\n');

      const cues = parseSrt(original);
      expect(buildSrt(cues)).toBe(original);
    });
  });
});
