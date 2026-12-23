import type { SubtitleCue } from '../subtitles/subtitle.types';

export interface WhisperSegment {
  start?: number;
  end?: number;
  text?: string;
}

export function msToSrtTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function normalizeWhisperSegments(segments: WhisperSegment[]): SubtitleCue[] {
  const cues: SubtitleCue[] = [];

  for (const segment of segments) {
    const text = (segment.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) {
      continue;
    }

    const startMs = Math.max(0, Math.round((segment.start ?? 0) * 1000));
    const rawEndMs = Math.round((segment.end ?? 0) * 1000);
    const endMs = rawEndMs > startMs ? rawEndMs : startMs + 100;

    cues.push({
      id: cues.length + 1,
      startTime: msToSrtTimestamp(startMs),
      endTime: msToSrtTimestamp(endMs),
      startMs,
      endMs,
      zh: text,
    });
  }

  return cues;
}
