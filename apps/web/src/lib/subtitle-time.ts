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
