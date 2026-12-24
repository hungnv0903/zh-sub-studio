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
}

export interface SmartSegmentOptions {
  maxChars?: number;
  maxDurationMs?: number;
  pauseSplitMs?: number;
}

export const DEFAULT_MAX_CUE_CHARS = 16;
export const DEFAULT_MAX_CUE_DURATION_MS = 4000;
export const DEFAULT_PAUSE_SPLIT_MS = 300;

const SENTENCE_END_REGEX = /[。！？；!?;\n]$/;
const COMMA_BREAK_REGEX = /[，、,；;。！？!?]$/;
const CLAUSE_SPLIT_REGEX = /[^，、,。！？；!?;]+[，、,。！？；!?;]?/g;

export function msToSrtTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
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

function chunkByMaxChars(text: string, maxChars: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const out: string[] = [];
  for (let i = 0; i < trimmed.length; i += maxChars) {
    const slice = trimmed.slice(i, i + maxChars).trim();
    if (slice) out.push(slice);
  }
  return out;
}

export function splitLongSegment(
  segment: WhisperSegment,
  maxChars: number = DEFAULT_MAX_CUE_CHARS,
  maxDurationMs: number = DEFAULT_MAX_CUE_DURATION_MS,
): SubtitleCue[] {
  const text = (segment.text ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return [];

  const startMs = Math.max(0, Math.round((segment.start ?? 0) * 1000));
  const rawEndMs = Math.round((segment.end ?? 0) * 1000);
  const endMs = rawEndMs > startMs ? rawEndMs : startMs + 100;
  const durationMs = endMs - startMs;

  if (text.length <= maxChars && durationMs <= maxDurationMs) {
    return [makeCue(1, startMs, endMs, text)];
  }

  const rawClauses = text.match(CLAUSE_SPLIT_REGEX) ?? [text];
  const clauses: string[] = [];
  for (const raw of rawClauses) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    if (cleaned.length > maxChars + 4) {
      clauses.push(...chunkByMaxChars(cleaned, maxChars));
    } else {
      clauses.push(cleaned);
    }
  }

  // Group very short adjacent clauses together if still readable
  const grouped: string[] = [];
  for (const clause of clauses) {
    const prev = grouped[grouped.length - 1];
    if (
      prev &&
      !SENTENCE_END_REGEX.test(prev) &&
      prev.length + clause.length <= maxChars
    ) {
      grouped[grouped.length - 1] = `${prev}${clause}`;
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

function clampOverlappingCues(cues: SubtitleCue[]): SubtitleCue[] {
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

export function normalizeWhisperWords(
  words: WhisperWord[],
  options: SmartSegmentOptions = {},
): SubtitleCue[] {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CUE_CHARS;
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_CUE_DURATION_MS;
  const pauseSplitMs = options.pauseSplitMs ?? DEFAULT_PAUSE_SPLIT_MS;

  const cues: SubtitleCue[] = [];
  let bufText = '';
  let bufStartMs = 0;
  let bufEndMs = 0;

  const flush = () => {
    const cleaned = bufText.replace(/\s+/g, ' ').trim();
    if (!cleaned) {
      bufText = '';
      return;
    }
    cues.push(makeCue(cues.length + 1, bufStartMs, bufEndMs, cleaned));
    bufText = '';
  };

  for (const item of words) {
    const piece = item.word ?? '';
    if (!piece.trim()) continue;

    const startMs = Math.max(0, Math.round((item.start ?? 0) * 1000));
    const endMs = Math.max(startMs, Math.round((item.end ?? 0) * 1000));

    if (bufText.length > 0) {
      const gapMs = startMs - bufEndMs;
      const wouldExceedChars = bufText.trim().length + piece.trim().length > maxChars;
      const wouldExceedDuration = endMs - bufStartMs > maxDurationMs;

      if (gapMs >= pauseSplitMs || wouldExceedChars || wouldExceedDuration) {
        flush();
      }
    }

    if (bufText.length === 0) {
      bufStartMs = startMs;
    }

    bufText += piece;
    bufEndMs = Math.max(bufEndMs, endMs);

    const trimmedBuf = bufText.trim();
    if (
      SENTENCE_END_REGEX.test(trimmedBuf) ||
      (COMMA_BREAK_REGEX.test(trimmedBuf) &&
        (trimmedBuf.length >= 6 || bufEndMs - bufStartMs >= 1800))
    ) {
      flush();
    }
  }

  flush();
  return clampOverlappingCues(cues);
}

export function normalizeWhisperSegments(
  segments: WhisperSegment[],
  options: SmartSegmentOptions = {},
): SubtitleCue[] {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CUE_CHARS;
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_CUE_DURATION_MS;
  const cues: SubtitleCue[] = [];

  for (const segment of segments) {
    const parts = splitLongSegment(segment, maxChars, maxDurationMs);
    for (const part of parts) {
      cues.push({
        ...part,
        id: cues.length + 1,
      });
    }
  }

  return clampOverlappingCues(cues);
}
