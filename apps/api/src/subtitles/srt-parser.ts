import iconv from 'iconv-lite';
import jschardet from 'jschardet';
import type {
  DecodedSubtitleBuffer,
  ParsedSrtResult,
  SubtitleCue,
} from './subtitle.types';

const TIMESTAMP_LINE_REGEX =
  /^(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})(?:\s+.*)?$/;

const ASS_TAG_REGEX = /\{[^}]*\}/g;
const HTML_TAG_REGEX = /<\/?[a-zA-Z][^>]*>/g;
const ASS_LINE_BREAK_REGEX = /\\[Nn]/g;

function normalizeEncodingName(detected: string | undefined): string {
  if (!detected) {
    return 'utf-8';
  }

  const lower = detected.trim().toLowerCase();

  if (lower === 'utf-8' || lower === 'utf8' || lower === 'ascii') {
    return 'utf-8';
  }
  if (
    lower === 'gb2312' ||
    lower === 'gbk' ||
    lower === 'x-gbk' ||
    lower === 'gb18030' ||
    lower === 'hz-gb-2312'
  ) {
    return 'gb18030';
  }
  if (lower === 'big5' || lower === 'big5-hkscs' || lower === 'x-big5') {
    return 'big5';
  }
  if (iconv.encodingExists(lower)) {
    return lower;
  }

  return 'utf-8';
}

export function decodeSubtitleBuffer(buffer: Buffer): DecodedSubtitleBuffer {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    return {
      text: buffer.subarray(3).toString('utf8'),
      encoding: 'utf-8',
    };
  }

  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return {
      text: iconv.decode(buffer.subarray(2), 'utf-16le'),
      encoding: 'utf-16le',
    };
  }

  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return {
      text: iconv.decode(buffer.subarray(2), 'utf-16be'),
      encoding: 'utf-16be',
    };
  }

  const detected = jschardet.detect(buffer);
  const encoding = normalizeEncodingName(detected.encoding);
  const rawText = iconv.decode(buffer, encoding);

  return {
    text: rawText.replace(/^\uFEFF/, ''),
    encoding,
  };
}

export function stripSubtitleTags(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(ASS_LINE_BREAK_REGEX, '\n')
    .replace(ASS_TAG_REGEX, '')
    .replace(HTML_TAG_REGEX, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim();
}

export function parseTimestampToMs(timestamp: string): number {
  const match = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/.exec(timestamp);
  if (!match) {
    throw new Error(`Invalid SRT timestamp: "${timestamp}"`);
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const milliseconds = Number(match[4]);

  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + milliseconds;
}

export function parseSrt(rawContent: string): SubtitleCue[] {
  const normalized = rawContent
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n');
    const firstLine = lines[0]?.trim() ?? '';
    const secondLine = lines[1]?.trim() ?? '';

    let id: number;
    let timestampLine: string;
    let textLines: string[];

    if (/^\d+$/.test(firstLine)) {
      id = Number(firstLine);
      timestampLine = secondLine;
      textLines = lines.slice(2);
    } else {
      id = cues.length + 1;
      timestampLine = firstLine;
      textLines = lines.slice(1);
    }

    const match = TIMESTAMP_LINE_REGEX.exec(timestampLine);
    if (!match || !match[1] || !match[2]) {
      throw new Error(`Invalid SRT timestamp line in cue ${id}: "${timestampLine}"`);
    }

    const startTime = match[1];
    const endTime = match[2];
    const zh = stripSubtitleTags(textLines.join('\n'));

    cues.push({
      id,
      startTime,
      endTime,
      startMs: parseTimestampToMs(startTime),
      endMs: parseTimestampToMs(endTime),
      zh,
    });
  }

  return cues;
}

export function parseSrtBuffer(buffer: Buffer): ParsedSrtResult {
  const decoded = decodeSubtitleBuffer(buffer);
  return {
    cues: parseSrt(decoded.text),
    encoding: decoded.encoding,
  };
}

export function buildSrt(cues: SubtitleCue[]): string {
  if (cues.length === 0) {
    return '';
  }

  return (
    cues
      .map((cue) => {
        const text = cue.vi !== undefined && cue.vi.length > 0 ? cue.vi : cue.zh;
        return `${cue.id}\n${cue.startTime} --> ${cue.endTime}\n${text}`;
      })
      .join('\n\n') + '\n'
  );
}
