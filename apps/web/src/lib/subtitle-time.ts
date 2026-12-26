import type { SubtitleCue } from './types';

export function msToSrtTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function findActiveCue(
  cues: SubtitleCue[],
  currentMs: number,
): SubtitleCue | undefined {
  for (const cue of cues) {
    if (cue.disabled) continue;
    if (currentMs >= cue.startMs && currentMs <= cue.endMs) {
      return cue;
    }
  }
  return undefined;
}

export function updateCueTiming(
  cues: SubtitleCue[],
  cueId: number,
  startMs: number,
  endMs: number,
): SubtitleCue[] {
  const safeStart = Math.max(0, Math.round(startMs));
  const safeEnd = Math.max(safeStart + 100, Math.round(endMs));

  return cues.map((cue) =>
    cue.id === cueId
      ? {
          ...cue,
          startMs: safeStart,
          endMs: safeEnd,
          startTime: msToSrtTime(safeStart),
          endTime: msToSrtTime(safeEnd),
        }
      : cue,
  );
}

export function splitCueAtTime(
  cues: SubtitleCue[],
  cueId: number,
  splitMs: number,
): SubtitleCue[] {
  const index = cues.findIndex((c) => c.id === cueId);
  if (index === -1) return cues;

  const target = cues[index];
  if (!target) return cues;

  const mid = Math.round(
    splitMs > target.startMs + 200 && splitMs < target.endMs - 200
      ? splitMs
      : (target.startMs + target.endMs) / 2,
  );

  const viText = (target.vi ?? '').trim();
  const words = viText.length > 0 ? viText.split(/\s+/) : [];
  const half = Math.ceil(words.length / 2);

  const first: SubtitleCue = {
    ...target,
    endMs: mid,
    endTime: msToSrtTime(mid),
    vi: words.length > 1 ? words.slice(0, half).join(' ') : viText,
  };

  const second: SubtitleCue = {
    ...target,
    id: target.id + 1,
    startMs: mid,
    startTime: msToSrtTime(mid),
    vi: words.length > 1 ? words.slice(half).join(' ') : viText,
  };

  const merged = [...cues.slice(0, index), first, second, ...cues.slice(index + 1)];
  return merged.map((cue, idx) => ({ ...cue, id: idx + 1 }));
}

export function mergeCueWithNext(cues: SubtitleCue[], cueId: number): SubtitleCue[] {
  const index = cues.findIndex((c) => c.id === cueId);
  if (index === -1 || index >= cues.length - 1) return cues;

  const current = cues[index];
  const next = cues[index + 1];
  if (!current || !next) return cues;

  const combinedVi = [current.vi?.trim(), next.vi?.trim()]
    .filter((part): part is string => Boolean(part && part.length > 0))
    .join(' ');

  const mergedCue: SubtitleCue = {
    ...current,
    endMs: Math.max(current.endMs, next.endMs),
    endTime: msToSrtTime(Math.max(current.endMs, next.endMs)),
    zh: `${current.zh}\n${next.zh}`.trim(),
    vi: combinedVi,
  };

  const result = [
    ...cues.slice(0, index),
    mergedCue,
    ...cues.slice(index + 2),
  ];
  return result.map((cue, idx) => ({ ...cue, id: idx + 1 }));
}

const CLAUSE_SPLIT_REGEX = /[^，、,。！？；!?;]+[，、,。！？；!?;]?/g;
const SENTENCE_END_REGEX = /[。！？；!?;\n]$/;

function splitTextByMax(text: string, maxChars: number): string[] {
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

export function autoSplitLongCues(
  cues: SubtitleCue[],
  maxZhChars: number = 16,
  maxDurationMs: number = 4000,
): { cues: SubtitleCue[]; splitCount: number } {
  const output: SubtitleCue[] = [];
  let splitCount = 0;

  for (const cue of cues) {
    const zh = cue.zh.replace(/\s+/g, ' ').trim();
    const durationMs = Math.max(100, cue.endMs - cue.startMs);

    if (zh.length <= maxZhChars && durationMs <= maxDurationMs) {
      output.push({ ...cue, id: output.length + 1 });
      continue;
    }

    const rawClauses = zh.match(CLAUSE_SPLIT_REGEX) ?? [zh];
    const clauses: string[] = [];
    for (const raw of rawClauses) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      if (cleaned.length > maxZhChars + 4) {
        clauses.push(...splitTextByMax(cleaned, maxZhChars));
      } else {
        clauses.push(cleaned);
      }
    }

    const grouped: string[] = [];
    for (const clause of clauses) {
      const prev = grouped[grouped.length - 1];
      if (
        prev &&
        !SENTENCE_END_REGEX.test(prev) &&
        prev.length + clause.length <= maxZhChars
      ) {
        grouped[grouped.length - 1] = `${prev}${clause}`;
      } else {
        grouped.push(clause);
      }
    }

    if (grouped.length <= 1) {
      output.push({ ...cue, id: output.length + 1 });
      continue;
    }

    splitCount++;
    const totalWeight = grouped.reduce(
      (sum, part) => sum + Math.max(1, part.replace(/[，、,。！？；!?;.\s]/g, '').length),
      0,
    );

    let cursorMs = cue.startMs;
    grouped.forEach((part, idx) => {
      const isLast = idx === grouped.length - 1;
      const weight = Math.max(1, part.replace(/[，、,。！？；!?;.\s]/g, '').length);
      const partEndMs = isLast
        ? cue.endMs
        : Math.min(cue.endMs, cursorMs + Math.round((durationMs * weight) / totalWeight));

      output.push({
        id: output.length + 1,
        startMs: cursorMs,
        endMs: Math.max(cursorMs + 100, partEndMs),
        startTime: msToSrtTime(cursorMs),
        endTime: msToSrtTime(Math.max(cursorMs + 100, partEndMs)),
        zh: part,
        vi: undefined,
      });
      cursorMs = partEndMs;
    });
  }

  return { cues: output, splitCount };
}

export function clampOverlapsClient(cues: SubtitleCue[]): {
  cues: SubtitleCue[];
  fixedCount: number;
} {
  let fixedCount = 0;
  const next = cues.map((cue) => ({ ...cue }));
  for (let i = 1; i < next.length; i++) {
    const prev = next[i - 1];
    const curr = next[i];
    if (!prev || !curr) continue;
    if (curr.startMs < prev.endMs) {
      fixedCount++;
      const adjustedStart = prev.endMs;
      curr.startMs = adjustedStart;
      curr.startTime = msToSrtTime(adjustedStart);
      if (curr.endMs < adjustedStart + 100) {
        curr.endMs = adjustedStart + 100;
        curr.endTime = msToSrtTime(curr.endMs);
      }
    }
  }
  return { cues: next, fixedCount };
}

export function addCueAfter(
  cues: SubtitleCue[],
  afterCueId: number | null,
  currentMs: number,
): SubtitleCue[] {
  const safeStart = Math.max(0, Math.round(currentMs));
  const insertIdx =
    afterCueId !== null ? cues.findIndex((c) => c.id === afterCueId) : -1;

  let startMs = safeStart;
  if (insertIdx !== -1 && cues[insertIdx]) {
    startMs = cues[insertIdx].endMs;
  } else if (cues.length > 0 && safeStart === 0) {
    startMs = cues[cues.length - 1]!.endMs;
  }
  const endMs = startMs + 2000;

  const newCue: SubtitleCue = {
    id: cues.length + 1,
    startMs,
    endMs,
    startTime: msToSrtTime(startMs),
    endTime: msToSrtTime(endMs),
    zh: '',
    vi: '',
  };

  const merged =
    insertIdx !== -1
      ? [...cues.slice(0, insertIdx + 1), newCue, ...cues.slice(insertIdx + 1)]
      : [...cues, newCue];

  return merged.map((cue, idx) => ({ ...cue, id: idx + 1 }));
}

export function stripTrailingSubtitlePunctuation(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (/(\.{2,}|…)$/.test(trimmed)) {
        return trimmed;
      }
      return trimmed.replace(/[.,，。、]+$/, '').trimEnd();
    })
    .join('\n');
}

export function cleanCuesTrailingPunctuation(cues: SubtitleCue[]): {
  cues: SubtitleCue[];
  changedIds: number[];
} {
  const changedIds: number[] = [];
  const next = cues.map((cue) => {
    if (!cue.vi) return cue;
    const cleaned = stripTrailingSubtitlePunctuation(cue.vi);
    if (cleaned !== cue.vi) {
      changedIds.push(cue.id);
      return { ...cue, vi: cleaned };
    }
    return cue;
  });
  return { cues: next, changedIds };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function countMatchesInCues(
  cues: SubtitleCue[],
  findText: string,
  caseSensitive: boolean = false,
): { totalMatches: number; matchedCues: number } {
  const needle = findText;
  if (!needle) return { totalMatches: 0, matchedCues: 0 };
  const regex = new RegExp(escapeRegExp(needle), caseSensitive ? 'g' : 'gi');
  let totalMatches = 0;
  let matchedCues = 0;
  for (const cue of cues) {
    const text = cue.vi ?? '';
    if (!text) continue;
    const matches = text.match(regex);
    if (matches && matches.length > 0) {
      totalMatches += matches.length;
      matchedCues++;
    }
  }
  return { totalMatches, matchedCues };
}

export function replaceInCues(
  cues: SubtitleCue[],
  findText: string,
  replaceText: string,
  caseSensitive: boolean = false,
): {
  cues: SubtitleCue[];
  changedIds: number[];
  totalReplacements: number;
} {
  if (!findText) {
    return { cues, changedIds: [], totalReplacements: 0 };
  }
  const regex = new RegExp(escapeRegExp(findText), caseSensitive ? 'g' : 'gi');
  const changedIds: number[] = [];
  let totalReplacements = 0;

  const next = cues.map((cue) => {
    const current = cue.vi ?? '';
    if (!current) return cue;
    const matches = current.match(regex);
    if (!matches || matches.length === 0) return cue;
    totalReplacements += matches.length;
    changedIds.push(cue.id);
    // Use function replacer so `$&` or `$1` in replaceText are treated literally
    const updated = current.replace(regex, () => replaceText);
    return { ...cue, vi: updated };
  });

  return { cues: next, changedIds, totalReplacements };
}
