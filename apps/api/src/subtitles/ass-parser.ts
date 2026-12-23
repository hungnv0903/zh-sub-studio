import { decodeSubtitleBuffer, stripSubtitleTags } from './srt-parser';
import type { ParsedSrtResult, SubtitleCue } from './subtitle.types';

const ASS_TIMESTAMP_REGEX = /^(\d+):(\d{2}):(\d{2})\.(\d{2})$/;

function assTimeToMs(timestamp: string): number {
  const match = ASS_TIMESTAMP_REGEX.exec(timestamp.trim());
  if (!match) {
    throw new Error(`Invalid ASS timestamp: "${timestamp}"`);
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const centiseconds = Number(match[4]);

  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + centiseconds * 10;
}

function msToSrtTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function msToAssTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const centiseconds = Math.floor((safe % 1000) / 10);

  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}

export function parseAss(rawContent: string): SubtitleCue[] {
  const normalized = rawContent
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  let inEventsSection = false;
  let formatFields: string[] = [
    'layer',
    'start',
    'end',
    'style',
    'name',
    'marginl',
    'marginr',
    'marginv',
    'effect',
    'text',
  ];

  const cues: SubtitleCue[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    if (line.startsWith('[') && line.endsWith(']')) {
      inEventsSection = line.toLowerCase() === '[events]';
      continue;
    }

    if (!inEventsSection) {
      continue;
    }

    if (line.toLowerCase().startsWith('format:')) {
      formatFields = line
        .slice('format:'.length)
        .split(',')
        .map((field) => field.trim().toLowerCase());
      continue;
    }

    if (!line.toLowerCase().startsWith('dialogue:')) {
      continue;
    }

    const payload = line.slice('dialogue:'.length).trimStart();
    const parts = payload.split(',');
    const fieldCount = formatFields.length;
    if (parts.length < fieldCount) {
      continue;
    }

    const head = parts.slice(0, fieldCount - 1);
    const textValue = parts.slice(fieldCount - 1).join(',');
    const values = [...head, textValue];

    const startIndex = formatFields.indexOf('start');
    const endIndex = formatFields.indexOf('end');
    const textIndex = formatFields.indexOf('text');

    const startRaw = startIndex >= 0 ? values[startIndex] : undefined;
    const endRaw = endIndex >= 0 ? values[endIndex] : undefined;
    const textRaw = textIndex >= 0 ? values[textIndex] : undefined;

    if (!startRaw || !endRaw || textRaw === undefined) {
      continue;
    }

    const startMs = assTimeToMs(startRaw);
    const endMs = assTimeToMs(endRaw);
    const zh = stripSubtitleTags(textRaw);

    cues.push({
      id: cues.length + 1,
      startTime: msToSrtTimestamp(startMs),
      endTime: msToSrtTimestamp(endMs),
      startMs,
      endMs,
      zh,
    });
  }

  return cues;
}

export function parseAssBuffer(buffer: Buffer): ParsedSrtResult {
  const decoded = decodeSubtitleBuffer(buffer);
  return {
    cues: parseAss(decoded.text),
    encoding: decoded.encoding,
  };
}

export interface BuildAssOptions {
  title?: string;
  fontName?: string;
  fontSize?: number;
}

export function buildAss(cues: SubtitleCue[], options: BuildAssOptions = {}): string {
  const title = options.title ?? 'ZH-VN Subtitle Studio';
  const fontName = options.fontName ?? 'Arial';
  const fontSize = options.fontSize ?? 54;

  const header = [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,40,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const dialogues = cues.map((cue) => {
    const start = msToAssTimestamp(cue.startMs);
    const end = msToAssTimestamp(cue.endMs);
    const rawText = cue.vi !== undefined && cue.vi.length > 0 ? cue.vi : cue.zh;
    const escapedText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\\N');
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${escapedText}`;
  });

  return [...header, ...dialogues].join('\n') + '\n';
}
