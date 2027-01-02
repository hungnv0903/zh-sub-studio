import type { SubtitleCue } from '../subtitles/subtitle.types';

export interface WhisperSegment {
  start?: number;
  end?: number;
  text?: string;
}

export interface WhisperWord {
  word?: string;
  start?: number;
  end?: number;
  speaker?: string;
}

export interface SmartSegmentOptions {
  maxChars?: number;
  hardMaxChars?: number;
  maxDurationMs?: number;
  pauseSplitMs?: number;
  language?: string;
}

export const DEFAULT_MAX_CUE_CHARS = 16;
export const DEFAULT_HARD_MAX_CUE_CHARS = 22;
export const DEFAULT_LATIN_MAX_CUE_CHARS = 38;
export const DEFAULT_LATIN_HARD_MAX_CUE_CHARS = 48;
export const DEFAULT_MAX_CUE_DURATION_MS = 4000;
export const DEFAULT_PAUSE_SPLIT_MS = 300;

const SENTENCE_END_REGEX = /[。！？；!?;.\n]$/;
const COMMA_BREAK_REGEX = /[，、,；;。！？!?]$/;
const CLAUSE_SPLIT_REGEX = /[^，、,。！？；!?;]+[，、,。！？；!?;]?/g;
const CJK_CHAR_REGEX = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const ZH_FINAL_PARTICLE_REGEX = /[呢吗吧啊呀嘛哦哈啦了么]$/;
const ZH_CLAUSE_STARTER_REGEX = /^[我你他她咱那这可但然所谁怎哪]/;

interface BufferedToken {
  text: string;
  startMs: number;
  endMs: number;
  speaker?: string;
}

export function msToSrtTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function isLatinLanguageHint(language?: string, sampleText?: string): boolean {
  const lang = language?.trim().toLowerCase();
  if (lang === 'vi' || lang === 'vi-vn' || lang === 'en' || lang === 'en-us') {
    return true;
  }
  if (lang === 'zh' || lang === 'zh-cn' || lang === 'zh-tw') {
    return false;
  }
  if (sampleText && sampleText.trim().length > 0) {
    const cjkCount = (sampleText.match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g) ?? []).length;
    const latinCount = (sampleText.match(/[A-Za-zÀ-ỹ]/g) ?? []).length;
    return latinCount > cjkCount;
  }
  return false;
}

function makeCue(id: number, startMs: number, endMs: number, zh: string): SubtitleCue {
  const safeStart = Math.max(0, Math.round(startMs));
  const safeEnd = Math.max(safeStart + 100, Math.round(endMs));
  return {
    id,
    startTime: msToSrtTimestamp(safeStart),
    endTime: msToSrtTimestamp(safeEnd),
    startMs: safeStart,
    endMs: safeEnd,
    zh,
  };
}

function joinTokens(tokens: BufferedToken[], isLatin: boolean): string {
  if (tokens.length === 0) return '';
  let joined = '';
  for (const token of tokens) {
    if (!joined) {
      joined = token.text;
      continue;
    }
    if (
      isLatin &&
      !joined.endsWith(' ') &&
      !token.text.startsWith(' ') &&
      !/^[,.;!?，。！？、]/.test(token.text)
    ) {
      joined += ` ${token.text}`;
    } else {
      joined += token.text;
    }
  }
  return joined.replace(/\s+/g, ' ').trim();
}

function chunkByMaxChars(
  text: string,
  maxChars: number,
  isLatin: boolean,
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  if (isLatin) {
    const words = trimmed.split(/\s+/);
    const out: string[] = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (current && candidate.length > maxChars) {
        out.push(current);
        current = w;
      } else {
        current = candidate;
      }
    }
    if (current) out.push(current);
    return out;
  }

  // CJK lookback split on sentence-final particles instead of blind char chop
  const out: string[] = [];
  let cursor = 0;
  const hardLimit = Math.max(maxChars + 4, Math.round(maxChars * 1.35));

  while (cursor < trimmed.length) {
    const remaining = trimmed.length - cursor;
    if (remaining <= maxChars) {
      out.push(trimmed.slice(cursor).trim());
      break;
    }

    let bestEnd = Math.min(trimmed.length, cursor + maxChars);
    let bestScore = -1;
    const minEnd = cursor + Math.max(5, Math.floor(maxChars * 0.45));
    const maxEnd = Math.min(trimmed.length, cursor + hardLimit);

    for (let pos = minEnd; pos <= maxEnd; pos++) {
      const leftChar = trimmed[pos - 1] ?? '';
      const rightChar = trimmed[pos] ?? '';
      let score = 0;
      if (ZH_FINAL_PARTICLE_REGEX.test(leftChar)) score += 45;
      if (ZH_CLAUSE_STARTER_REGEX.test(rightChar)) score += 18;
      if (score > 0) {
        const distPenalty = Math.abs(pos - (cursor + maxChars)) * 1.5;
        const total = score - distPenalty;
        if (total > bestScore) {
          bestScore = total;
          bestEnd = pos;
        }
      }
    }

    const slice = trimmed.slice(cursor, bestEnd).trim();
    if (slice) out.push(slice);
    cursor = bestEnd;
  }

  return out;
}

export function splitLongSegment(
  segment: WhisperSegment,
  maxChars?: number,
  maxDurationMs: number = DEFAULT_MAX_CUE_DURATION_MS,
  language?: string,
): SubtitleCue[] {
  const text = (segment.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return [];

  const isLatin = isLatinLanguageHint(language, text);
  const effectiveMaxChars =
    maxChars ?? (isLatin ? DEFAULT_LATIN_MAX_CUE_CHARS : DEFAULT_MAX_CUE_CHARS);

  const startMs = Math.max(0, Math.round((segment.start ?? 0) * 1000));
  const rawEndMs = Math.round((segment.end ?? 0) * 1000);
  const endMs = rawEndMs > startMs ? rawEndMs : startMs + 100;
  const durationMs = endMs - startMs;

  if (text.length <= effectiveMaxChars && durationMs <= maxDurationMs) {
    return [makeCue(1, startMs, endMs, text)];
  }

  const rawClauses = text.match(CLAUSE_SPLIT_REGEX) ?? [text];
  const clauses: string[] = [];
  for (const raw of rawClauses) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    if (cleaned.length > effectiveMaxChars + 4) {
      clauses.push(...chunkByMaxChars(cleaned, effectiveMaxChars, isLatin));
    } else {
      clauses.push(cleaned);
    }
  }

  // Group very short adjacent clauses together if still readable
  const grouped: string[] = [];
  for (const clause of clauses) {
    const prev = grouped[grouped.length - 1];
    const sep = isLatin && prev && !prev.endsWith(' ') ? ' ' : '';
    if (
      prev &&
      !SENTENCE_END_REGEX.test(prev) &&
      prev.length + sep.length + clause.length <= effectiveMaxChars
    ) {
      grouped[grouped.length - 1] = `${prev}${sep}${clause}`;
    } else {
      grouped.push(clause);
    }
  }

  const totalWeight = grouped.reduce(
    (sum, part) => sum + Math.max(1, part.replace(/[，、,。！？；!?;.\s]/g, '').length),
    0,
  );

  const cues: SubtitleCue[] = [];
  let cursorMs = startMs;

  grouped.forEach((part, index) => {
    const isLast = index === grouped.length - 1;
    const weight = Math.max(1, part.replace(/[，、,。！？；!?;.\s]/g, '').length);
    const partEndMs = isLast
      ? endMs
      : Math.min(endMs, cursorMs + Math.round((durationMs * weight) / totalWeight));

    cues.push(makeCue(index + 1, cursorMs, Math.max(cursorMs + 100, partEndMs), part));
    cursorMs = partEndMs;
  });

  return cues;
}

export function clampOverlappingCues(cues: SubtitleCue[]): SubtitleCue[] {
  for (let i = 1; i < cues.length; i++) {
    const prev = cues[i - 1];
    const curr = cues[i];
    if (!prev || !curr) continue;

    if (prev.endMs > curr.startMs) {
      // Prefer trimming previous cue end when it stays >= 100ms; otherwise nudge current start
      if (curr.startMs - prev.startMs >= 100) {
        prev.endMs = curr.startMs;
        prev.endTime = msToSrtTimestamp(prev.endMs);
      } else {
        curr.startMs = prev.endMs;
        curr.startTime = msToSrtTimestamp(curr.startMs);
        if (curr.endMs <= curr.startMs) {
          curr.endMs = curr.startMs + 100;
          curr.endTime = msToSrtTimestamp(curr.endMs);
        }
      }
    }
  }
  return cues;
}

function findBestLookbackSplit(
  tokens: BufferedToken[],
  isLatin: boolean,
  softMaxChars: number,
): number {
  if (tokens.length <= 1) return tokens.length;

  const minChars = isLatin
    ? Math.max(10, Math.floor(softMaxChars * 0.35))
    : Math.max(5, Math.floor(softMaxChars * 0.4));

  let bestIndex = -1;
  let bestScore = -Infinity;
  let fallbackIndex = -1;

  for (let splitIdx = 1; splitIdx < tokens.length; splitIdx++) {
    const leftTokens = tokens.slice(0, splitIdx);
    const leftText = joinTokens(leftTokens, isLatin);
    const leftLen = leftText.length;

    if (leftLen <= softMaxChars) {
      fallbackIndex = splitIdx;
    }

    if (leftLen < minChars || leftLen > softMaxChars + 2) {
      continue;
    }

    const prevToken = tokens[splitIdx - 1]!;
    const nextToken = tokens[splitIdx]!;
    const prevTrimmed = prevToken.text.trim();
    const nextTrimmed = nextToken.text.trim();
    const gapMs = Math.max(0, nextToken.startMs - prevToken.endMs);

    let score = 0;

    if (SENTENCE_END_REGEX.test(prevTrimmed)) {
      score += 100;
    } else if (COMMA_BREAK_REGEX.test(prevTrimmed)) {
      score += 65;
    }

    // Natural breathing micro-pause (100ms+) is strongly preferred over 0ms mid-phrase cuts
    if (gapMs >= 100) {
      score += 50 + Math.min(30, Math.round((gapMs - 100) / 8));
    }

    if (!isLatin) {
      if (ZH_FINAL_PARTICLE_REGEX.test(prevTrimmed)) {
        score += 45;
      }
      if (ZH_CLAUSE_STARTER_REGEX.test(nextTrimmed)) {
        score += 18;
      }
    }

    if (score > 0) {
      // Slightly prefer split points near softMaxChars to avoid overly short fragments
      const closenessBonus = Math.max(0, 10 - Math.abs(softMaxChars - leftLen));
      const total = score + closenessBonus;
      if (total > bestScore) {
        bestScore = total;
        bestIndex = splitIdx;
      }
    }
  }

  if (bestIndex !== -1) {
    return bestIndex;
  }
  return fallbackIndex !== -1 ? fallbackIndex : tokens.length - 1;
}

/**
 * Trims abnormally stretched Whisper word timestamps caused by leading or trailing silence/BGM.
 * Prevents subtitles from appearing seconds before a character opens their mouth
 * or lingering on screen long after they finished speaking.
 */
export function sanitizeWhisperWords(
  words: WhisperWord[],
  isLatin: boolean,
): WhisperWord[] {
  const valid = words
    .filter((w) => typeof w.word === 'string' && w.word.trim().length > 0)
    .map((w) => {
      const start = Math.max(0, w.start ?? 0);
      const end = Math.max(start, w.end ?? start);
      return {
        word: w.word ?? '',
        start,
        end,
        ...(w.speaker ? { speaker: w.speaker } : {}),
      };
    });

  for (let i = 0; i < valid.length; i++) {
    const curr = valid[i]!;
    const cleanLen = Math.max(
      1,
      curr.word.replace(/[\p{P}\p{S}\s]/gu, '').length,
    );
    const maxWordSec = isLatin
      ? Math.max(1.2, cleanLen * 0.25)
      : Math.max(1.2, cleanLen * 0.45);
    const dur = curr.end - curr.start;

    if (dur <= maxWordSec) {
      continue;
    }

    const prev = i > 0 ? valid[i - 1]! : null;
    const next = i + 1 < valid.length ? valid[i + 1]! : null;
    const gapBefore = prev ? curr.start - prev.end : Infinity;
    const gapAfter = next ? next.start - curr.end : Infinity;

    if (next && gapAfter < 0.2 && gapBefore >= 0.25) {
      // Whisper pulled leading silence onto the opening word -> snap start forward near end
      curr.start = Math.max(curr.start, curr.end - maxWordSec);
    } else {
      // Whisper stretched trailing silence onto the closing word -> trim end back near start
      curr.end = Math.min(curr.end, curr.start + maxWordSec);
    }
  }

  return valid;
}

const CJK_SENTENCE_SPLIT_REGEX = /[^。！？；!?;]+[。！？；!?;]+|[^。！？；!?;]+/g;
const LATIN_SENTENCE_SPLIT_REGEX = /[^!?;]+[!?;]+|[^!?;]+/g;

/**
 * Splits multi-sentence phrase tokens (e.g. TinyASR or Whisper returning
 * "还不束手就擒？你方才叫俺什么？" inside a single word span) at internal sentence
 * terminators (。！？!?) with proportional timestamps so back-to-back character turns
 * become distinct subtitle cues instead of getting merged together.
 */
export function expandMultiSentenceWords(
  words: WhisperWord[],
  isLatin: boolean,
): WhisperWord[] {
  const expanded: WhisperWord[] = [];

  for (const item of words) {
    const raw = (item.word ?? '').trim();
    if (!raw) continue;

    let parts: string[];
    if (isLatin) {
      // Split on !/?/; or sentence period followed by space + uppercase letter (avoiding "Mr. Smith" / "3.5")
      const byBang = raw.match(LATIN_SENTENCE_SPLIT_REGEX) ?? [raw];
      parts = byBang.flatMap((seg) =>
        seg
          .split(/(?<=(?:^|[^A-Z0-9])[a-z]{2,}\.)\s+(?=[A-ZÀ-Ỹ])/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      );
    } else {
      parts = (raw.match(CJK_SENTENCE_SPLIT_REGEX) ?? [raw])
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }

    if (parts.length <= 1) {
      expanded.push(item);
      continue;
    }

    const start = Math.max(0, item.start ?? 0);
    const end = Math.max(start + 0.1, item.end ?? start);
    const dur = end - start;
    const weights = parts.map((p) =>
      Math.max(1, p.replace(/[\p{P}\p{S}\s]/gu, '').length),
    );
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);

    let cursor = start;
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      const partEnd = isLast
        ? end
        : Math.min(end, cursor + (dur * weights[i]!) / totalWeight);
      expanded.push({
        word: parts[i]!,
        start: cursor,
        end: Math.max(cursor + 0.05, partEnd),
        ...(item.speaker ? { speaker: item.speaker } : {}),
      });
      cursor = partEnd;
    }
  }

  return expanded;
}

export function normalizeWhisperWords(
  words: WhisperWord[],
  options: SmartSegmentOptions = {},
): SubtitleCue[] {
  const sampleText = words
    .slice(0, 30)
    .map((w) => w.word ?? '')
    .join('');
  const isLatin = isLatinLanguageHint(options.language, sampleText);
  const sanitizedWords = expandMultiSentenceWords(
    sanitizeWhisperWords(words, isLatin),
    isLatin,
  );

  const softMaxChars =
    options.maxChars ??
    (isLatin ? DEFAULT_LATIN_MAX_CUE_CHARS : DEFAULT_MAX_CUE_CHARS);
  const hardMaxChars =
    options.hardMaxChars ??
    (options.maxChars !== undefined
      ? options.maxChars
      : isLatin
        ? DEFAULT_LATIN_HARD_MAX_CUE_CHARS
        : DEFAULT_HARD_MAX_CUE_CHARS);
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_CUE_DURATION_MS;
  const pauseSplitMs = options.pauseSplitMs ?? DEFAULT_PAUSE_SPLIT_MS;
  const commaMinChars = isLatin ? 16 : 6;

  const cues: SubtitleCue[] = [];
  let buffer: BufferedToken[] = [];

  const emitSlice = (slice: BufferedToken[]) => {
    const text = joinTokens(slice, isLatin);
    if (!text) return;
    const startMs = slice[0]!.startMs;
    const endMs = Math.max(startMs, slice[slice.length - 1]!.endMs);
    cues.push(makeCue(cues.length + 1, startMs, endMs, text));
  };

  const flushAll = () => {
    if (buffer.length === 0) return;
    emitSlice(buffer);
    buffer = [];
  };

  const flushAtBestLookback = () => {
    if (buffer.length === 0) return;
    const splitIdx = findBestLookbackSplit(buffer, isLatin, softMaxChars);
    if (splitIdx <= 0 || splitIdx >= buffer.length) {
      flushAll();
      return;
    }
    emitSlice(buffer.slice(0, splitIdx));
    buffer = buffer.slice(splitIdx);
  };

  for (const item of sanitizedWords) {
    const rawPiece = item.word ?? '';
    if (!rawPiece.trim()) continue;

    const startMs = Math.max(0, Math.round((item.start ?? 0) * 1000));
    const endMs = Math.max(startMs, Math.round((item.end ?? 0) * 1000));
    const token: BufferedToken = {
      text: rawPiece,
      startMs,
      endMs,
      ...(item.speaker ? { speaker: item.speaker } : {}),
    };

    if (buffer.length > 0) {
      const prev = buffer[buffer.length - 1]!;
      const speakerChanged =
        Boolean(prev.speaker) &&
        Boolean(token.speaker) &&
        prev.speaker !== token.speaker;
      const gapMs = startMs - prev.endMs;
      if (speakerChanged || gapMs >= pauseSplitMs) {
        flushAll();
      }
    }

    if (buffer.length > 0) {
      const candidateTokens = [...buffer, token];
      const candidateLen = joinTokens(candidateTokens, isLatin).length;
      const candidateDur = endMs - buffer[0]!.startMs;

      if (candidateLen > hardMaxChars || candidateDur > maxDurationMs) {
        if (hardMaxChars > softMaxChars) {
          flushAtBestLookback();
        } else {
          // Strict maxChars caller: still try lookback if a natural break exists inside buffer
          const splitIdx = findBestLookbackSplit(buffer, isLatin, softMaxChars);
          const bufLen = joinTokens(buffer, isLatin).length;
          if (splitIdx > 0 && splitIdx < buffer.length && bufLen >= softMaxChars) {
            // Only split early if there was an actual semantic/pause break
            const prevTok = buffer[splitIdx - 1]!;
            const nextTok = buffer[splitIdx]!;
            const hasNaturalBreak =
              SENTENCE_END_REGEX.test(prevTok.text.trim()) ||
              COMMA_BREAK_REGEX.test(prevTok.text.trim()) ||
              nextTok.startMs - prevTok.endMs >= 100 ||
              (!isLatin &&
                (ZH_FINAL_PARTICLE_REGEX.test(prevTok.text.trim()) ||
                  ZH_CLAUSE_STARTER_REGEX.test(nextTok.text.trim())));
            if (hasNaturalBreak) {
              emitSlice(buffer.slice(0, splitIdx));
              buffer = buffer.slice(splitIdx);
            } else {
              flushAll();
            }
          } else {
            flushAll();
          }
        }
      }
    }

    buffer.push(token);

    const currentText = joinTokens(buffer, isLatin);
    const currentDur = buffer[buffer.length - 1]!.endMs - buffer[0]!.startMs;

    // For English abbreviations like "Mr." don't flush on tiny single dot unless >= 6 chars
    const endsSentence =
      SENTENCE_END_REGEX.test(currentText) &&
      (!isLatin || currentText.length >= 6 || !/\.$/.test(currentText));

    if (
      endsSentence ||
      (COMMA_BREAK_REGEX.test(currentText) &&
        (currentText.length >= commaMinChars || currentDur >= 1800))
    ) {
      flushAll();
    }
  }

  // Drain any remaining buffer cleanly (splitting if it grew past softMaxChars via lookback window)
  while (buffer.length > 0) {
    const remainingText = joinTokens(buffer, isLatin);
    if (remainingText.length > softMaxChars + 2 && buffer.length > 1) {
      const prevLen = buffer.length;
      flushAtBestLookback();
      if (buffer.length === prevLen) {
        flushAll();
      }
    } else {
      flushAll();
    }
  }

  // Sanity check: keep CJK detection helper referenced for future heuristics
  void CJK_CHAR_REGEX;
  return clampOverlappingCues(cues);
}

export function normalizeWhisperSegments(
  segments: WhisperSegment[],
  options: SmartSegmentOptions = {},
): SubtitleCue[] {
  const cues: SubtitleCue[] = [];

  for (const segment of segments) {
    const parts = splitLongSegment(
      segment,
      options.maxChars,
      options.maxDurationMs ?? DEFAULT_MAX_CUE_DURATION_MS,
      options.language,
    );
    for (const part of parts) {
      cues.push({
        ...part,
        id: cues.length + 1,
      });
    }
  }

  return clampOverlappingCues(cues);
}

/**
 * Reconciles Whisper word-level timestamps with segment-level timestamps.
 * When Whisper drops leading intro, trailing outro, or mid-video speech from `words`
 * (common on >10 min videos or music-heavy intros), recovers those uncovered segments
 * and merges them chronologically without duplicating covered speech.
 */
export function reconcileWordsAndSegments(
  words: WhisperWord[],
  segments: WhisperSegment[],
  options: SmartSegmentOptions = {},
): { cues: SubtitleCue[]; words: WhisperWord[]; recoveredFromSegments: boolean } {
  const validWords = Array.isArray(words)
    ? words.filter((w) => typeof w.word === 'string' && w.word.trim().length > 0)
    : [];
  const hasWords = validWords.length > 0;
  const hasSegments = Array.isArray(segments) && segments.length > 0;

  if (!hasWords) {
    return {
      cues: hasSegments ? normalizeWhisperSegments(segments, options) : [],
      words: [],
      recoveredFromSegments: false,
    };
  }

  const wordCues = normalizeWhisperWords(validWords, options);
  if (!hasSegments) {
    return { cues: wordCues, words: validWords, recoveredFromSegments: false };
  }

  const missingSegments: WhisperSegment[] = [];
  for (const seg of segments) {
    const text = (seg.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const segStartMs = Math.max(0, Math.round((seg.start ?? 0) * 1000));
    const segEndMs = Math.max(segStartMs + 100, Math.round((seg.end ?? 0) * 1000));
    const segDur = segEndMs - segStartMs;

    const coveredByWords = wordCues.some((cue) => {
      const overlap = Math.min(cue.endMs, segEndMs) - Math.max(cue.startMs, segStartMs);
      return overlap >= Math.min(350, Math.round(segDur * 0.35));
    });

    if (!coveredByWords) {
      missingSegments.push(seg);
    }
  }

  if (missingSegments.length === 0) {
    return { cues: wordCues, words: validWords, recoveredFromSegments: false };
  }

  const recoveredCues = normalizeWhisperSegments(missingSegments, options);
  if (recoveredCues.length === 0) {
    return { cues: wordCues, words: validWords, recoveredFromSegments: false };
  }

  const merged = [...wordCues, ...recoveredCues]
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
    .map((cue, idx) => ({ ...cue, id: idx + 1 }));

  const recoveredWords: WhisperWord[] = recoveredCues.map((cue) => ({
    word: cue.zh,
    start: cue.startMs / 1000,
    end: cue.endMs / 1000,
  }));
  const mergedWords = [...validWords, ...recoveredWords].sort(
    (a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.end ?? 0) - (b.end ?? 0),
  );

  return {
    cues: clampOverlappingCues(merged),
    words: mergedWords,
    recoveredFromSegments: true,
  };
}

export interface MergeRangeCuesParams {
  existingCues: SubtitleCue[];
  rescuedCues: SubtitleCue[];
  startOffsetMs: number;
  endOffsetMs?: number;
  mode: 'merge' | 'replace';
}

/**
 * Shifts rescued ASR cues by `startOffsetMs` and merges or replaces them inside
 * an existing project's subtitle timeline cleanly without overlapping timestamps.
 */
export function mergeRangeCues(params: MergeRangeCuesParams): {
  cues: SubtitleCue[];
  addedCount: number;
} {
  const offset = Math.max(0, Math.round(params.startOffsetMs));
  const rangeEnd =
    typeof params.endOffsetMs === 'number' && params.endOffsetMs > offset
      ? Math.round(params.endOffsetMs)
      : null;

  const shiftedRescued: SubtitleCue[] = [];
  for (const cue of params.rescuedCues) {
    const text = cue.zh.replace(/\s+/g, ' ').trim();
    if (!text) continue;

    const startMs = offset + Math.max(0, Math.round(cue.startMs));
    const rawEndMs = offset + Math.max(Math.round(cue.startMs) + 100, Math.round(cue.endMs));
    if (rangeEnd !== null && startMs >= rangeEnd + 300) {
      continue;
    }
    const endMs =
      rangeEnd !== null ? Math.min(Math.max(startMs + 100, rawEndMs), rangeEnd + 500) : rawEndMs;

    shiftedRescued.push({
      ...cue,
      startMs,
      endMs,
      startTime: msToSrtTimestamp(startMs),
      endTime: msToSrtTimestamp(endMs),
      zh: text,
    });
  }

  if (shiftedRescued.length === 0) {
    return { cues: params.existingCues, addedCount: 0 };
  }

  const effectiveRangeEnd =
    rangeEnd ?? Math.max(...shiftedRescued.map((c) => c.endMs));

  let keptExisting: SubtitleCue[];
  let acceptedRescued: SubtitleCue[];

  if (params.mode === 'replace') {
    keptExisting = params.existingCues.filter((cue) => {
      const overlap =
        Math.min(cue.endMs, effectiveRangeEnd) - Math.max(cue.startMs, offset);
      const dur = Math.max(1, cue.endMs - cue.startMs);
      return overlap < Math.min(250, Math.round(dur * 0.35));
    });
    acceptedRescued = shiftedRescued;
  } else {
    keptExisting = [...params.existingCues];
    acceptedRescued = shiftedRescued.filter((rc) => {
      const dur = Math.max(1, rc.endMs - rc.startMs);
      const overlapsExisting = keptExisting.some((ec) => {
        const overlap = Math.min(ec.endMs, rc.endMs) - Math.max(ec.startMs, rc.startMs);
        return overlap >= Math.min(250, Math.round(dur * 0.3));
      });
      return !overlapsExisting;
    });
  }

  if (acceptedRescued.length === 0) {
    return { cues: params.existingCues, addedCount: 0 };
  }

  const combined = [...keptExisting, ...acceptedRescued]
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
    .map((cue, idx) => ({ ...cue, id: idx + 1 }));

  return {
    cues: clampOverlappingCues(combined),
    addedCount: acceptedRescued.length,
  };
}

const DEFAULT_TINYASR_PAUSE_SPLIT_MS = 700;
const FRAGMENT_MERGE_MAX_GAP_MS = 850;
const FRAGMENT_MERGE_MAX_DURATION_MS = 4800;

function cleanFragmentLength(text: string): number {
  return text.replace(/[\p{P}\p{S}\s]/gu, '').length;
}

/**
 * Merges orphaned ultra-short subtitle fragments (e.g. 1-3 CJK chars like "罪。", "10万，",
 * "这点酒", "俺老孙") into their immediately adjacent cue when separated only by a short
 * breath pause (<= 850ms) and still within readable length/duration limits.
 */
export function mergeTinyFragments(
  cues: SubtitleCue[],
  isLatin: boolean,
): SubtitleCue[] {
  if (cues.length <= 1) return cues;

  const tinyMaxCleanLen = isLatin ? 8 : 3;
  const shortClauseMaxCleanLen = isLatin ? 16 : 6;
  const softCombinedChars = isLatin
    ? DEFAULT_LATIN_MAX_CUE_CHARS
    : DEFAULT_MAX_CUE_CHARS;
  const maxCombinedChars = isLatin
    ? DEFAULT_LATIN_HARD_MAX_CUE_CHARS + 2
    : DEFAULT_HARD_MAX_CUE_CHARS + 2;

  const joinText = (a: string, b: string) =>
    isLatin ? `${a.trim()} ${b.trim()}`.replace(/\s+/g, ' ').trim() : `${a.trim()}${b.trim()}`;

  let current = cues.map((c) => ({ ...c }));

  for (let pass = 0; pass < 2; pass++) {
    let changed = false;

    // Pass A: Attach trailing tiny fragment backward onto unfinished previous cue
    const afterBackward: SubtitleCue[] = [];
    for (const cue of current) {
      const prev = afterBackward[afterBackward.length - 1];
      const isTiny = cleanFragmentLength(cue.zh) <= tinyMaxCleanLen;
      if (
        prev &&
        isTiny &&
        !SENTENCE_END_REGEX.test(prev.zh.trim()) &&
        cue.startMs - prev.endMs <= FRAGMENT_MERGE_MAX_GAP_MS
      ) {
        const mergedZh = joinText(prev.zh, cue.zh);
        const mergedDur = cue.endMs - prev.startMs;
        if (
          mergedZh.length <= maxCombinedChars &&
          mergedDur <= FRAGMENT_MERGE_MAX_DURATION_MS
        ) {
          prev.zh = mergedZh;
          prev.endMs = Math.max(prev.endMs, cue.endMs);
          prev.endTime = msToSrtTimestamp(prev.endMs);
          changed = true;
          continue;
        }
      }
      afterBackward.push(cue);
    }

    // Pass B: Attach leading unfinished tiny fragment (or short dangling half-clause) forward onto next cue
    const afterForward: SubtitleCue[] = [];
    for (let i = 0; i < afterBackward.length; i++) {
      const cue = afterBackward[i]!;
      const next = afterBackward[i + 1];
      const cleanLen = cleanFragmentLength(cue.zh);
      const isTiny = cleanLen <= tinyMaxCleanLen;
      const isShortUnfinished = cleanLen <= shortClauseMaxCleanLen;
      if (
        next &&
        isShortUnfinished &&
        !SENTENCE_END_REGEX.test(cue.zh.trim()) &&
        next.startMs - cue.endMs <= FRAGMENT_MERGE_MAX_GAP_MS
      ) {
        const mergedZh = joinText(cue.zh, next.zh);
        const mergedDur = next.endMs - cue.startMs;
        const maxCharsAllowed = isTiny ? maxCombinedChars : softCombinedChars;
        const maxDurAllowed = isTiny
          ? FRAGMENT_MERGE_MAX_DURATION_MS
          : DEFAULT_MAX_CUE_DURATION_MS;
        if (
          mergedZh.length <= maxCharsAllowed &&
          mergedDur <= maxDurAllowed
        ) {
          next.zh = mergedZh;
          next.startMs = Math.min(cue.startMs, next.startMs);
          next.startTime = msToSrtTimestamp(next.startMs);
          changed = true;
          continue;
        }
      }
      afterForward.push(cue);
    }

    current = afterForward;
    if (!changed) break;
  }

  return clampOverlappingCues(
    current.map((cue, idx) => ({
      ...cue,
      id: idx + 1,
    })),
  );
}

/**
 * Normalizes client-side ASR word timestamps (e.g. TinyASR running locally in browser WASM)
 * into clean, non-overlapping SubtitleCue[] without uploading audio or requiring cloud ASR keys.
 */
export function normalizeClientTranscriptWords(
  rawWords: WhisperWord[],
  options: SmartSegmentOptions & { sameLanguageCaption?: boolean } = {},
): { cues: SubtitleCue[]; words: WhisperWord[] } {
  const words: WhisperWord[] = [];
  for (const item of rawWords) {
    const text = typeof item.word === 'string' ? item.word : '';
    if (!text.trim()) continue;
    const start = Number.isFinite(item.start) ? Math.max(0, item.start!) : 0;
    const rawEnd = Number.isFinite(item.end) ? item.end! : start;
    const end = Math.max(start, rawEnd);
    words.push({
      word: text,
      start,
      end,
      ...(item.speaker ? { speaker: item.speaker } : {}),
    });
  }

  if (words.length === 0) {
    return { cues: [], words: [] };
  }

  words.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.end ?? 0) - (b.end ?? 0));

  const sampleText = words
    .slice(0, 30)
    .map((w) => w.word ?? '')
    .join('');
  const isLatin = isLatinLanguageHint(options.language, sampleText);

  const baseCues = normalizeWhisperWords(words, {
    maxChars: options.maxChars,
    hardMaxChars: options.hardMaxChars,
    maxDurationMs: options.maxDurationMs,
    // TinyASR emits tight word-level timestamps; 700ms avoids splitting mid-sentence breath pauses
    pauseSplitMs: options.pauseSplitMs ?? DEFAULT_TINYASR_PAUSE_SPLIT_MS,
    language: options.language,
  });

  const mergedCues = mergeTinyFragments(baseCues, isLatin);

  const cues = options.sameLanguageCaption
    ? mergedCues.map((cue) => ({ ...cue, vi: cue.zh }))
    : mergedCues;

  return { cues, words };
}
