import { describe, expect, it } from 'vitest';
import {
  mergeRangeCues,
  normalizeClientTranscriptWords,
  normalizeWhisperSegments,
  normalizeWhisperWords,
  reconcileWordsAndSegments,
  splitLongSegment,
} from './asr-normalizer';

describe('asr-normalizer smart splitting', () => {
  it('splits a long continuous Whisper segment on Chinese punctuation with proportional timestamps', () => {
    const cues = splitLongSegment(
      {
        start: 16.04,
        end: 29.66,
        text: '未生育时,我的开口只如一厘米,经历过分娩后,它可能拉成一道浅浅的横纹,无论形态如何,我始终在此镇守。',
      },
      16,
      4000,
    );

    expect(cues.length).toBeGreaterThanOrEqual(3);
    expect(cues[0]?.startMs).toBe(16040);
    expect(cues[cues.length - 1]?.endMs).toBe(29660);
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i]!.startMs).toBe(cues[i - 1]!.endMs);
    }
    expect(cues.every((c) => c.zh.length <= 22)).toBe(true);
  });

  it('normalizes word-level timestamps into short CapCut-style cues on pauses and punctuation', () => {
    const cues = normalizeWhisperWords([
      { word: '我', start: 0.0, end: 0.2 },
      { word: '只', start: 0.2, end: 0.4 },
      { word: '做', start: 0.4, end: 0.6 },
      { word: '两', start: 0.6, end: 0.8 },
      { word: '件', start: 0.8, end: 1.0 },
      { word: '事。', start: 1.0, end: 1.3 },
      { word: '关门', start: 1.9, end: 2.3 },
      { word: '和', start: 2.3, end: 2.5 },
      { word: '开门', start: 2.5, end: 2.9 },
    ]);

    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      id: 1,
      startMs: 0,
      endMs: 1300,
      zh: '我只做两件事。',
    });
    expect(cues[1]).toMatchObject({
      id: 2,
      startMs: 1900,
      endMs: 2900,
      zh: '关门和开门',
    });
  });

  it('breaks word stream on maxChars even without punctuation or pause', () => {
    const words = Array.from({ length: 20 }, (_, i) => ({
      word: '字',
      start: i * 0.2,
      end: i * 0.2 + 0.2,
    }));

    const cues = normalizeWhisperWords(words, { maxChars: 10, maxDurationMs: 10000 });
    expect(cues).toHaveLength(2);
    expect(cues[0]?.zh).toHaveLength(10);
    expect(cues[1]?.zh).toHaveLength(10);
  });

  it('automatically splits oversized segments inside normalizeWhisperSegments', () => {
    const longText =
      '平日里,我的分泌物粘稠如浆,像一道天然的防护墙,挡下细菌和病原体,不许它们上行,到了排卵期,激素轻轻一换。';
    const cues = normalizeWhisperSegments([{ start: 0, end: 18, text: longText }]);

    expect(cues.length).toBeGreaterThanOrEqual(4);
    expect(cues[0]?.id).toBe(1);
    expect(cues[cues.length - 1]?.id).toBe(cues.length);
    expect(cues[cues.length - 1]?.endMs).toBe(18000);
  });

  it('clamps minor Whisper word-timestamp overlaps so adjacent cues never overlap', () => {
    const cues = normalizeWhisperWords([
      { word: '你好。', start: 14.48, end: 16.2 },
      { word: '我们走', start: 16.18, end: 19.1 },
    ]);

    expect(cues).toHaveLength(2);
    expect(cues[0]!.endMs).toBeLessThanOrEqual(cues[1]!.startMs);
    expect(cues[0]!.endMs).toBe(16180);
    expect(cues[1]!.startMs).toBe(16180);
  });

  it('uses lookback scoring on Chinese sentence particles and micro-pauses instead of hard-chopping at 16 chars', () => {
    // Reproduces the exact user-reported Chinese speech without punctuation
    const chars = Array.from(
      '怎么样抓一个小时那山鱼给谁呢山鱼是我的我给你拿钱你拿好多钱你只敢说你只敢说我自己说',
    );
    const words = chars.map((ch, idx) => {
      // Simulate tiny natural breathing gap (140ms < 300ms pauseSplitMs) after '呢' (idx 13) and '钱' (idx 23)
      const extraOffset = (idx > 13 ? 0.14 : 0) + (idx > 23 ? 0.14 : 0);
      const start = idx * 0.18 + extraOffset;
      return { word: ch, start, end: start + 0.16 };
    });

    const cues = normalizeWhisperWords(words, { language: 'zh' });
    // First cue should end cleanly right after '呢' instead of dragging '山鱼' into cue 1
    expect(cues[0]?.zh).toBe('怎么样抓一个小时那山鱼给谁呢');
    expect(cues[1]?.zh.startsWith('山鱼')).toBe(true);
  });

  it('preserves word boundaries and wider readable limits for Latin languages (vi/en)', () => {
    const tokens = [
      'Xin',
      ' chào',
      ' các',
      ' bạn,',
      ' hôm',
      ' nay',
      ' chúng',
      ' ta',
      ' sẽ',
      ' đi',
      ' bắt',
      ' lươn',
      ' đồng',
      ' ngoài',
      ' ruộng',
      ' nhé.',
    ];
    const words = tokens.map((word, idx) => ({
      word,
      start: idx * 0.2,
      end: idx * 0.2 + 0.18,
    }));

    const cues = normalizeWhisperWords(words, { language: 'vi' });
    expect(cues.length).toBeGreaterThanOrEqual(1);
    expect(cues.length).toBeLessThanOrEqual(3);
    // Joined text must preserve spaces between words cleanly
    expect(cues.map((c) => c.zh).join(' ')).toContain('chúng ta sẽ đi bắt lươn đồng');
  });

  it('recovers missing intro/outro/gap speech from segments when Whisper words drops the opening', () => {
    const words = [
      { word: '咱们', start: 18.0, end: 18.5 },
      { word: '开始', start: 18.5, end: 19.0 },
      { word: '钓鱼吧。', start: 19.0, end: 20.0 },
    ];
    const segments = [
      { start: 0.5, end: 5.5, text: '新的一年新的开始，终极寒冬庇护所来了！' },
      { start: 18.0, end: 20.0, text: '咱们开始钓鱼吧。' },
      { start: 28.0, end: 31.0, text: '谢谢大家收看！' },
    ];

    const { cues, words: reconciledWords, recoveredFromSegments } = reconcileWordsAndSegments(words, segments, { language: 'zh' });
    expect(recoveredFromSegments).toBe(true);
    expect(cues.length).toBeGreaterThanOrEqual(3);
    expect(cues[0]?.startMs).toBe(500);
    expect(cues[0]?.zh).toContain('新的一年');
    expect(cues.some((c) => c.zh.includes('咱们开始钓鱼吧'))).toBe(true);
    expect(cues[cues.length - 1]?.zh).toContain('谢谢大家收看');
    expect(cues.map((c) => c.id)).toEqual(cues.map((_, idx) => idx + 1));
    // Reconciled words must include both recovered segments and original words chronologically
    expect(reconciledWords.length).toBeGreaterThanOrEqual(5);
    expect(reconciledWords[0]?.start).toBeCloseTo(0.5, 1);
    expect(reconciledWords[reconciledWords.length - 1]?.end).toBeCloseTo(31.0, 1);
  });

  it('merges rescued intro cues cleanly in merge and replace modes with shifted offsets', () => {
    const existing = [
      {
        id: 1,
        startTime: '00:00:18,000',
        endTime: '00:00:21,000',
        startMs: 18000,
        endMs: 21000,
        zh: '咱们开始钓鱼吧。',
        vi: "Let's start fishing.",
      },
      {
        id: 2,
        startTime: '00:00:22,000',
        endTime: '00:00:25,000',
        startMs: 22000,
        endMs: 25000,
        zh: '今天零下十五度。',
        vi: "It's -15°C today.",
      },
    ];

    const rescuedLocal = [
      {
        id: 1,
        startTime: '00:00:01,000',
        endTime: '00:00:04,500',
        startMs: 1000,
        endMs: 4500,
        zh: '大家好，欢迎来到寒冬庇护所。',
      },
      // Overlaps slightly with existing cue 1 (18000..21000) — must be skipped in merge mode
      {
        id: 2,
        startTime: '00:00:17,800',
        endTime: '00:00:19,500',
        startMs: 17800,
        endMs: 19500,
        zh: '咱们开始',
      },
    ];

    const merged = mergeRangeCues({
      existingCues: existing,
      rescuedCues: rescuedLocal,
      startOffsetMs: 0,
      endOffsetMs: 18500,
      mode: 'merge',
    });

    expect(merged.addedCount).toBe(1);
    expect(merged.cues).toHaveLength(3);
    expect(merged.cues[0]).toMatchObject({
      id: 1,
      startMs: 1000,
      endMs: 4500,
      zh: '大家好，欢迎来到寒冬庇护所。',
    });
    expect(merged.cues[1]).toMatchObject({
      id: 2,
      startMs: 18000,
      vi: "Let's start fishing.",
    });

    // Replace mode replaces existing cues inside [18000..21500]
    const replaced = mergeRangeCues({
      existingCues: existing,
      rescuedCues: [
        {
          id: 1,
          startTime: '00:00:00,200',
          endTime: '00:00:02,500',
          startMs: 200,
          endMs: 2500,
          zh: '重扫的新台词。',
        },
      ],
      startOffsetMs: 18000,
      endOffsetMs: 21500,
      mode: 'replace',
    });
    expect(replaced.addedCount).toBe(1);
    expect(replaced.cues).toHaveLength(2);
    expect(replaced.cues[0]).toMatchObject({
      id: 1,
      startMs: 18200,
      endMs: 20500,
      zh: '重扫的新台词。',
    });
    expect(replaced.cues[1]?.zh).toBe('今天零下十五度。');
  });

  it('trims abnormally stretched Whisper word timestamps that start too early or linger after speech ends', () => {
    const words = [
      // Whisper mistakenly attached 3.5s of leading silence onto the opening 2-char word
      { word: '你好', start: 0.2, end: 4.5 },
      { word: '大家。', start: 4.55, end: 5.1 },
      // Whisper stretched the closing 2-char word 5 seconds into trailing silence
      { word: '出发', start: 8.0, end: 13.5 },
    ];

    const cues = normalizeWhisperWords(words, { language: 'zh' });
    expect(cues).toHaveLength(2);
    // Cue 1 should NOT start 4s early before speech at ~3.6s
    expect(cues[0]!.startMs).toBeGreaterThanOrEqual(3000);
    expect(cues[0]!.endMs).toBe(5100);
    // Cue 2 ("出发") should NOT linger 5.5s on screen after speaking ends
    expect(cues[1]!.startMs).toBe(8000);
    expect(cues[1]!.endMs - cues[1]!.startMs).toBeLessThanOrEqual(1600);
  });

  it('normalizes client-side TinyASR word timestamps cleanly into SubtitleCue[] and pre-fills vi for auto-caption mode', () => {
    const { cues, words } = normalizeClientTranscriptWords(
      [
        { word: '大', start: 0.2, end: 0.4 },
        { word: '家', start: 0.4, end: 0.6 },
        { word: '好', start: 0.6, end: 0.8 },
        { word: '。', start: 0.8, end: 0.9 },
        { word: '   ', start: 1.0, end: 1.1 },
        { word: '欢', start: 1.5, end: 1.7 },
        { word: '迎', start: 1.7, end: 1.9 },
        { word: '收', start: 1.9, end: 2.1 },
        { word: '看', start: 2.1, end: 2.3 },
        { word: '！', start: 2.3, end: 2.4 },
      ],
      { language: 'zh', sameLanguageCaption: true },
    );

    expect(words).toHaveLength(9);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      id: 1,
      startMs: 200,
      endMs: 900,
      zh: '大家好。',
      vi: '大家好。',
    });
    expect(cues[1]).toMatchObject({
      id: 2,
      startMs: 1500,
      endMs: 2400,
      zh: '欢迎收看！',
      vi: '欢迎收看！',
    });
  });

  it('keeps natural TinyASR breath pauses (350-650ms) intact and merges orphaned 1-3 char fragments cleanly', () => {
    // Reproduces the exact real-world TinyASR word timestamps from Đại Náo Thiên Cung EP 01
    const { cues } = normalizeClientTranscriptWords(
      [
        { word: '大王，', start: 0.04, end: 0.5 },
        { word: '10万天兵', start: 0.55, end: 1.2 },
        { word: '围了花果山，', start: 1.25, end: 2.0 },
        { word: '说要拿你们', start: 2.1, end: 2.84 },
        // 360ms breath pause before the final character '罪。'
        { word: '罪。', start: 3.2, end: 3.7 },
        // Real 7s silence pause -> new sentence at 10.64s
        { word: '10万，', start: 17.36, end: 17.96 },
        // 520ms breath pause
        { word: '这点酒', start: 18.48, end: 18.84 },
        // 760ms breath pause
        { word: '可不够分呐。', start: 19.6, end: 20.6 },
      ],
      { language: 'zh', sameLanguageCaption: false },
    );

    // Must NOT leave isolated 1-char '罪。' or 3-char '10万，' / '这点酒' as standalone cues!
    expect(cues.some((c) => c.zh === '罪。')).toBe(false);
    expect(cues.some((c) => c.zh === '10万，')).toBe(false);
    expect(cues.some((c) => c.zh === '这点酒')).toBe(false);
    // The second sentence ("10万，这点酒可不够分呐。") stays grouped cleanly into 1 cue
    const wineCue = cues.find((c) => c.zh.includes('可不够分呐'));
    expect(wineCue?.zh).toBe('10万，这点酒可不够分呐。');
    expect(wineCue?.startMs).toBe(17360);
    expect(wineCue?.endMs).toBe(20600);
  });

  it('splits multi-sentence tokens on internal 。！？!? so two back-to-back characters become separate cues', () => {
    // Reproduces the exact two user-reported examples from Đại Náo Thiên Cung EP 01
    const { cues } = normalizeClientTranscriptWords(
      [
        { word: '立马温，', start: 44.92, end: 45.72 },
        { word: '还不束手就擒？你方才叫俺什么？', start: 46.04, end: 48.8 },
        { word: '好你个小哪吒，', start: 174.96, end: 176.08 },
        { word: '见面就下死手。谁让你是齐天大圣呢？', start: 176.36, end: 179.2 },
      ],
      { language: 'zh', sameLanguageCaption: false },
    );

    expect(cues).toHaveLength(4);
    // Speaker 1: Thiên binh
    expect(cues[0]?.zh).toBe('立马温，还不束手就擒？');
    // Speaker 2: Tôn Ngộ Không
    expect(cues[1]?.zh).toBe('你方才叫俺什么？');
    expect(cues[1]!.startMs).toBeGreaterThanOrEqual(cues[0]!.endMs);
    // Speaker 1: Tôn Ngộ Không
    expect(cues[2]?.zh).toBe('好你个小哪吒，见面就下死手。');
    // Speaker 2: Na Tra
    expect(cues[3]?.zh).toBe('谁让你是齐天大圣呢？');
    expect(cues[3]!.startMs).toBeGreaterThanOrEqual(cues[2]!.endMs);
  });

  it('forces a cue split whenever speaker label changes (e.g. Gemini speaker diarization spk:0 -> spk:1) even with 0ms pause', () => {
    const cues = normalizeWhisperWords(
      [
        { word: '快看前面', start: 1.0, end: 1.6, speaker: 'spk:0' },
        { word: '我知道了', start: 1.6, end: 2.2, speaker: 'spk:1' },
      ],
      { language: 'zh' },
    );

    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ startMs: 1000, endMs: 1600, zh: '快看前面' });
    expect(cues[1]).toMatchObject({ startMs: 1600, endMs: 2200, zh: '我知道了' });
  });
});
