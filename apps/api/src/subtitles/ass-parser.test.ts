import iconv from 'iconv-lite';
import { describe, expect, it } from 'vitest';
import { buildAss, parseAss, parseAssBuffer } from './ass-parser';

const SAMPLE_ASS = `[Script Info]
Title: Test Episode
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,54,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.25,0:00:04.50,Default,,0,0,0,,{\\an8}师尊，\\N弟子回来了！
Dialogue: 0,0:01:02.00,0:01:05.75,Default,林凡,0,0,0,,今天天气真好, 我们走吧。
Comment: 0,0:01:06.00,0:01:08.00,Default,,0,0,0,,这是一条注释应该跳过
`;

describe('ass-parser', () => {
  it('parses ASS Dialogue events, skips Comments, preserves commas in text, and strips tags', () => {
    const cues = parseAss(SAMPLE_ASS);

    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      id: 1,
      startTime: '00:00:01,250',
      endTime: '00:00:04,500',
      startMs: 1250,
      endMs: 4500,
      zh: '师尊，\n弟子回来了！',
    });
    expect(cues[1]).toEqual({
      id: 2,
      startTime: '00:01:02,000',
      endTime: '00:01:05,750',
      startMs: 62000,
      endMs: 65750,
      zh: '今天天气真好, 我们走吧。',
    });
  });

  it('decodes GBK-encoded ASS buffers accurately', () => {
    const gbkAss = iconv.encode(
      `[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.00,0:00:05.10,Default,,0,0,0,,听说魔教教主今晚要进攻青云山。
Dialogue: 0,0:00:06.00,0:00:09.20,Default,,0,0,0,,大家做好准备，千万不要掉以轻心。
`,
      'gbk',
    );

    const result = parseAssBuffer(gbkAss);

    expect(result.cues).toHaveLength(2);
    expect(result.cues[0]?.zh).toBe('听说魔教教主今晚要进攻青云山。');
    expect(result.encoding.length).toBeGreaterThan(0);
  });

  it('builds a valid ASS file using Vietnamese text and converting newlines to \\N', () => {
    const ass = buildAss(
      [
        {
          id: 1,
          startTime: '00:00:01,250',
          endTime: '00:00:04,500',
          startMs: 1250,
          endMs: 4500,
          zh: '师尊，\n弟子回来了！',
          vi: 'Sư tôn,\nđệ tử đã về!',
        },
        {
          id: 2,
          startTime: '00:01:02,000',
          endTime: '00:01:05,750',
          startMs: 62000,
          endMs: 65750,
          zh: '走吧',
        },
      ],
      { title: 'Tập 1' },
    );

    expect(ass).toContain('[Script Info]');
    expect(ass).toContain('Title: Tập 1');
    expect(ass).toContain('[V4+ Styles]');
    expect(ass).toContain('[Events]');
    expect(ass).toContain('Dialogue: 0,0:00:01.25,0:00:04.50,Default,,0,0,0,,Sư tôn,\\Nđệ tử đã về!');
    expect(ass).toContain('Dialogue: 0,0:01:02.00,0:01:05.75,Default,,0,0,0,,走吧');
  });
});
