import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createDefaultGenAiClient,
  GENAI_CLIENT_FACTORY,
  type GenAiClientFactory,
} from '../subtitles/gemini-translator.service';
import { withExponentialBackoff } from '../subtitles/retry';
import type { SourceLanguage, SubtitleCue } from '../subtitles/subtitle.types';
import {
  clampOverlappingCues,
  isLatinLanguageHint,
  msToSrtTimestamp,
  sanitizeWhisperWords,
  type WhisperWord,
} from './asr-normalizer';

export const DEFAULT_RESEGMENT_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_RESEGMENT_CONCURRENCY = 3;
export const DEFAULT_RESEGMENT_PER_BLOCK_TIMEOUT_MS = 12_000;
export const MAX_INTERNAL_SILENCE_GAP_MS = 650;

export interface CharTimeSlot {
  char: string;
  startMs: number;
  endMs: number;
  speaker?: string;
}

export interface ResegmentInput {
  cues: SubtitleCue[];
  words?: WhisperWord[];
  sourceLanguage?: SourceLanguage | string;
  apiKey?: string;
  model?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  concurrency?: number;
  perBlockTimeoutMs?: number;
  totalTimeoutMs?: number;
}

export interface ResegmentResult {
  cues: SubtitleCue[];
  applied: boolean;
}

const RESEGMENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    sentences: {
      type: 'array',
      description:
        'List of natural subtitle sentences split cleanly at semantic/speaker boundaries with proper punctuation, preserving the original spoken words verbatim.',
      items: { type: 'string' },
    },
  },
  required: ['sentences'],
};

const RESEGMENT_UTTERANCE_BATCH_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      description:
        'One entry per input utterance id; split each utterance independently without merging across different utterance ids.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          sentences: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['id', 'sentences'],
      },
    },
  },
  required: ['results'],
};

const STRIP_FOR_ALIGNMENT_REGEX = /[\p{P}\p{S}\s]/gu;

function normalizeCharForAlignment(ch: string): string {
  return ch.replace(STRIP_FOR_ALIGNMENT_REGEX, '').toLowerCase();
}

/**
 * Expands Whisper word-level timestamps into a character-level millisecond timeline
 * (first trimming abnormally stretched word silence drift) so semantic re-segmentation
 * recovers exact startMs/endMs for every split point.
 */
export function buildCharTimelineFromWords(
  words: WhisperWord[],
  isLatin?: boolean,
): CharTimeSlot[] {
  const sampleText = words
    .slice(0, 30)
    .map((w) => w.word ?? '')
    .join('');
  const effectiveLatin = isLatin ?? isLatinLanguageHint(undefined, sampleText);
  const sanitized = sanitizeWhisperWords(words, effectiveLatin);
  const slots: CharTimeSlot[] = [];

  for (const item of sanitized) {
    const raw = item.word ?? '';
    const chars = Array.from(raw);
    if (chars.length === 0) continue;

    const startMs = Math.max(0, Math.round((item.start ?? 0) * 1000));
    const rawEndMs = Math.round((item.end ?? 0) * 1000);
    const endMs = rawEndMs > startMs ? rawEndMs : startMs + 50;
    const duration = endMs - startMs;

    for (let i = 0; i < chars.length; i++) {
      const charStart = startMs + Math.round((duration * i) / chars.length);
      const charEnd =
        i === chars.length - 1
          ? endMs
          : Math.max(charStart + 1, startMs + Math.round((duration * (i + 1)) / chars.length));
      slots.push({
        char: chars[i]!,
        startMs: charStart,
        endMs: charEnd,
        ...(item.speaker ? { speaker: item.speaker } : {}),
      });
    }
  }

  return slots;
}

/**
 * Linearly interpolates a character-level millisecond timeline from existing SubtitleCue[],
 * enabling AI Smart Re-Segmentation on previously created projects without raw word timestamps.
 */
export function buildCharTimelineFromCues(cues: SubtitleCue[]): CharTimeSlot[] {
  const slots: CharTimeSlot[] = [];

  for (let idx = 0; idx < cues.length; idx++) {
    const cue = cues[idx]!;
    const chars = Array.from(cue.zh.replace(/\s+/g, ' ').trim());
    if (chars.length === 0) continue;

    const startMs = Math.max(0, Math.round(cue.startMs));
    const endMs = Math.max(startMs + 50, Math.round(cue.endMs));
    const duration = endMs - startMs;

    if (slots.length > 0 && isLatinLanguageHint(undefined, cue.zh)) {
      slots.push({ char: ' ', startMs, endMs: startMs });
    }

    for (let i = 0; i < chars.length; i++) {
      const charStart = startMs + Math.round((duration * i) / chars.length);
      const charEnd =
        i === chars.length - 1
          ? endMs
          : Math.max(charStart + 1, startMs + Math.round((duration * (i + 1)) / chars.length));
      slots.push({
        char: chars[i]!,
        startMs: charStart,
        endMs: charEnd,
      });
    }
  }

  return slots;
}

/**
 * Aligns AI-segmented sentences back to exact millisecond timestamps in `timeline`.
 * Strips punctuation & whitespace during comparison and allows tiny 1-3 char drift,
 * returning `null` if alignment diverges (guaranteeing zero text loss or broken timing).
 */
export function alignSentencesToCharTimeline(
  sentences: string[],
  timeline: CharTimeSlot[],
): SubtitleCue[] | null {
  const cleanedSentences = sentences
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 0);
  if (cleanedSentences.length === 0 || timeline.length === 0) {
    return null;
  }

  const normTimeline: Array<{ ch: string; slot: CharTimeSlot }> = [];
  for (const slot of timeline) {
    const norm = normalizeCharForAlignment(slot.char);
    if (norm.length > 0) {
      for (const c of Array.from(norm)) {
        normTimeline.push({ ch: c, slot });
      }
    }
  }

  if (normTimeline.length === 0) {
    return null;
  }

  const result: SubtitleCue[] = [];
  let cursor = 0;
  let totalExactMatches = 0;
  let totalMismatches = 0;
  const maxAllowedMismatches = Math.max(
    1,
    Math.floor(normTimeline.length * 0.18),
  );

  for (const sentence of cleanedSentences) {
    const rawChars = Array.from(sentence);
    const sentCharEntries: Array<{ ch: string; rawIdx: number }> = [];
    for (let rIdx = 0; rIdx < rawChars.length; rIdx++) {
      const norm = normalizeCharForAlignment(rawChars[rIdx]!);
      if (norm.length > 0) {
        for (const c of Array.from(norm)) {
          sentCharEntries.push({ ch: c, rawIdx: rIdx });
        }
      }
    }
    if (sentCharEntries.length === 0) continue;

    let firstMatchedIdx = -1;
    let lastMatchedIdx = -1;
    const matchedPairs: Array<{ rawIdx: number; tlIdx: number }> = [];
    let si = 0;

    while (si < sentCharEntries.length && cursor < normTimeline.length) {
      const currentSent = sentCharEntries[si]!;
      if (currentSent.ch === normTimeline[cursor]!.ch) {
        if (firstMatchedIdx === -1) firstMatchedIdx = cursor;
        lastMatchedIdx = cursor;
        matchedPairs.push({ rawIdx: currentSent.rawIdx, tlIdx: cursor });
        totalExactMatches++;
        si++;
        cursor++;
        continue;
      }

      // Small lookahead window (<=3 chars) to absorb minor punctuation/homophone slips
      let resynced = false;
      for (let look = 1; look <= 3 && !resynced; look++) {
        if (
          cursor + look < normTimeline.length &&
          currentSent.ch === normTimeline[cursor + look]!.ch
        ) {
          totalMismatches += look;
          cursor += look;
          resynced = true;
        } else if (
          si + look < sentCharEntries.length &&
          sentCharEntries[si + look]!.ch === normTimeline[cursor]!.ch
        ) {
          totalMismatches += look;
          si += look;
          resynced = true;
        }
      }

      if (!resynced) {
        totalMismatches++;
        if (firstMatchedIdx === -1) firstMatchedIdx = cursor;
        lastMatchedIdx = cursor;
        matchedPairs.push({ rawIdx: currentSent.rawIdx, tlIdx: cursor });
        si++;
        cursor++;
      }

      if (totalMismatches > maxAllowedMismatches) {
        return null;
      }
    }

    // Penalize trailing hallucinated text that ran past the end of the timeline
    if (si < sentCharEntries.length) {
      totalMismatches += sentCharEntries.length - si;
      if (totalMismatches > maxAllowedMismatches) {
        return null;
      }
    }

    if (firstMatchedIdx === -1 || lastMatchedIdx === -1 || matchedPairs.length === 0) {
      return null;
    }

    // Hard Silence-Gap & Speaker-Change Barrier: NEVER allow one subtitle cue to bridge
    // a >= 650ms silence pause OR cross from one speaker (spk:0) into another speaker (spk:1)!
    const splitPoints: number[] = [];
    for (let k = 1; k < matchedPairs.length; k++) {
      const prevPair = matchedPairs[k - 1]!;
      const nextPair = matchedPairs[k]!;
      const prevSlot = normTimeline[prevPair.tlIdx]!.slot;
      const nextSlot = normTimeline[nextPair.tlIdx]!.slot;
      const gapMs = nextSlot.startMs - prevSlot.endMs;
      const speakerChanged =
        Boolean(prevSlot.speaker) &&
        Boolean(nextSlot.speaker) &&
        prevSlot.speaker !== nextSlot.speaker;
      if (gapMs >= MAX_INTERNAL_SILENCE_GAP_MS || speakerChanged) {
        splitPoints.push(k);
      }
    }

    if (splitPoints.length === 0) {
      const startMs = normTimeline[firstMatchedIdx]!.slot.startMs;
      const endMs = Math.max(
        startMs + 100,
        normTimeline[lastMatchedIdx]!.slot.endMs,
      );

      result.push({
        id: result.length + 1,
        startTime: msToSrtTimestamp(startMs),
        endTime: msToSrtTimestamp(endMs),
        startMs,
        endMs,
        zh: sentence,
      });
    } else {
      const bounds = [0, ...splitPoints, matchedPairs.length];
      for (let b = 0; b < bounds.length - 1; b++) {
        const pairStart = bounds[b]!;
        const pairEnd = bounds[b + 1]! - 1;
        if (pairStart > pairEnd) continue;

        const firstPair = matchedPairs[pairStart]!;
        const lastPair = matchedPairs[pairEnd]!;
        const nextSegFirstRawIdx =
          b + 1 < bounds.length - 1
            ? matchedPairs[bounds[b + 1]!]!.rawIdx
            : rawChars.length;
        const sliceStartRaw = b === 0 ? 0 : firstPair.rawIdx;
        const subText = rawChars
          .slice(sliceStartRaw, nextSegFirstRawIdx)
          .join('')
          .replace(/^[,，、;；:：\s]+/, '')
          .replace(/[,，、\s]+$/, '')
          .trim();

        if (!subText) continue;
        const startMs = normTimeline[firstPair.tlIdx]!.slot.startMs;
        const endMs = Math.max(
          startMs + 100,
          normTimeline[lastPair.tlIdx]!.slot.endMs,
        );

        result.push({
          id: result.length + 1,
          startTime: msToSrtTimestamp(startMs),
          endTime: msToSrtTimestamp(endMs),
          startMs,
          endMs,
          zh: subText,
        });
      }
    }
  }

  // Ensure AI actually matched the spoken characters and did not truncate the tail
  const coverageRatio = cursor / normTimeline.length;
  const exactRatio = totalExactMatches / normTimeline.length;
  if (result.length === 0 || coverageRatio < 0.85 || exactRatio < 0.78) {
    return null;
  }

  return clampOverlappingCues(result);
}

function buildResegmentInstruction(sourceLanguage?: string): string {
  const lang = (sourceLanguage ?? 'zh').trim().toLowerCase();

  if (lang === 'vi' || lang === 'vi-vn') {
    return [
      'Bạn là biên tập viên tách câu phụ đề tiếng Việt chuẩn xác.',
      'Nhiệm vụ: Nhận một đoạn lời thoại thô từ ASR (có thể thiếu dấu câu hoặc dính liền nhiều câu) và tách thành danh sách câu phụ đề ngắn gọn, tự nhiên.',
      'Quy tắc BẮT BUỘC:',
      '1. GIỮ NGUYÊN 100% từng từ/chữ gốc theo đúng thứ tự. KHÔNG thêm từ mới, KHÔNG xóa từ, KHÔNG diễn giải lại.',
      '2. Chỉ thêm dấu câu chuẩn (, . ? !) và ngắt thành các câu phụ đề riêng biệt tại đúng ranh giới câu, vế câu hoặc lượt đổi người nói.',
      '3. Mỗi câu phụ đề nên dài vừa phải (khoảng 5–14 từ, <= 42 ký tự) để đọc nhanh trên video dọc/ngang, KHÔNG chặt ngang giữa cụm danh từ hay cụm động từ.',
      '4. Trả về đúng JSON object dạng {"sentences": ["...", "..."]}.',
    ].join('\n');
  }

  if (lang === 'en' || lang === 'en-us') {
    return [
      'You are an expert English subtitle segmentation editor.',
      'Task: Split a raw ASR speech transcript into clean, readable subtitle cues.',
      'MANDATORY rules:',
      '1. PRESERVE EVERY SINGLE ORIGINAL WORD verbatim in exact order. Do NOT add, delete, paraphrase, or translate words.',
      '2. Only restore proper punctuation (, . ? !), capitalization, and split at natural sentence, clause, or speaker-turn boundaries.',
      '3. Keep each subtitle cue concise (~5–12 words, <= 42 characters where possible). Never split mid-phrase or leave a single trailing word from the next sentence.',
      '4. Return a valid JSON object matching {"sentences": ["...", "..."]}.',
    ].join('\n');
  }

  return [
    '你是专业中文字幕断句编辑。',
    '任务：将语音识别(ASR)输出的连贯口语文本，按语义、句意和说话人切换准确断句，并补全恰当的中文标点符号（，。？！）。',
    '必须严格遵守以下规则：',
    '1. 严格保留原文的每一个汉字和顺序！绝对不要增删、改写、纠错或翻译任何汉字（即使有同音词如"山鱼"、"只敢"也必须原字保留，以便精确对齐时间轴）。',
    '2. 在自然停顿、完整分句或切换说话人处断开；每条字幕建议 5–16 个汉字（最长不超过 20 字），绝不把下一句的开头词拖到上一句末尾，也绝不把动词短语（如"只敢说"）从中间劈开。',
    '3. 仅返回符合 JSON Schema 的对象：{"sentences": ["...", "..."]}。',
  ].join('\n');
}

function buildUtteranceBatchInstruction(sourceLanguage?: string): string {
  const base = buildResegmentInstruction(sourceLanguage);
  return [
    base,
    'BATCH FORMAT RULE: Input is JSON {"utterances": [{"id": number, "text": string}]}. Each utterance is separated by silence in the video — NEVER merge text across different utterance ids. Return strictly {"results": [{"id": number, "sentences": ["...", "..."]}]} with one result per input id.',
  ].join('\n');
}

function parseUtteranceBatchResponse(
  rawText: string | null | undefined,
): Map<number, string[]> {
  const map = new Map<number, string[]>();
  if (!rawText || !rawText.trim()) return map;
  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null) return map;
  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.results)) return map;
  for (const entry of record.results) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const id =
      typeof item.id === 'number'
        ? item.id
        : typeof item.id === 'string' && /^\d+$/.test(item.id)
          ? Number(item.id)
          : NaN;
    if (!Number.isInteger(id) || !Array.isArray(item.sentences)) continue;
    const sentences = item.sentences
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (sentences.length > 0) {
      map.set(id, sentences);
    }
  }
  return map;
}

interface WordUtterance {
  id: number;
  slots: CharTimeSlot[];
  text: string;
  fallbackCues: SubtitleCue[];
  needsAi: boolean;
}

function splitWordTimelineIntoUtterances(
  cues: SubtitleCue[],
  words: WhisperWord[],
  isLatin: boolean,
): WordUtterance[] {
  const allSlots = buildCharTimelineFromWords(words, isLatin);
  if (allSlots.length === 0) return [];

  const shortLimit = isLatin ? 32 : 14;
  const utterances: WordUtterance[] = [];
  let startIdx = 0;

  const pushSlice = (slice: CharTimeSlot[]) => {
    if (slice.length === 0) return;
    const sliceStartMs = slice[0]!.startMs;
    const sliceEndMs = slice[slice.length - 1]!.endMs;
    const text = slice
      .map((s) => s.char)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return;

    const fallbackCues = cues.filter(
      (c) => c.endMs > sliceStartMs && c.startMs < sliceEndMs,
    );
    const cleanLen = text.replace(STRIP_FOR_ALIGNMENT_REGEX, '').length;
    // Keep short, cleanly-bounded isolated utterances on exact Whisper timestamps untouched!
    const needsAi = cleanLen > shortLimit || fallbackCues.length > 1;

    utterances.push({
      id: utterances.length + 1,
      slots: slice,
      text,
      fallbackCues,
      needsAi,
    });
  };

  for (let i = 1; i < allSlots.length; i++) {
    const prevSlot = allSlots[i - 1]!;
    const currSlot = allSlots[i]!;
    const gap = currSlot.startMs - prevSlot.endMs;
    const speakerChanged =
      Boolean(prevSlot.speaker) &&
      Boolean(currSlot.speaker) &&
      prevSlot.speaker !== currSlot.speaker;
    if (gap >= MAX_INTERNAL_SILENCE_GAP_MS || speakerChanged) {
      pushSlice(allSlots.slice(startIdx, i));
      startIdx = i;
    }
  }
  pushSlice(allSlots.slice(startIdx));

  return utterances;
}

function parseResegmentResponse(rawText: string | null | undefined): string[] {
  if (!rawText || !rawText.trim()) return [];
  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null) return [];
  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.sentences)) return [];
  return record.sentences
    .filter((item): item is string => typeof item === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

interface TimelineBlock {
  slots: CharTimeSlot[];
  fallbackCues: SubtitleCue[];
}

function splitIntoResegmentBlocks(
  cues: SubtitleCue[],
  words: WhisperWord[] | undefined,
  isLatin: boolean,
): TimelineBlock[] {
  const maxBlockChars = isLatin ? 2600 : 1200;
  const maxGapSplitMs = 3500;

  if (words && words.length > 0) {
    const allSlots = buildCharTimelineFromWords(words);
    if (allSlots.length === 0) return [];

    // Partition word-derived timeline into ~maxBlockChars blocks, preferring silence gaps
    const blocks: TimelineBlock[] = [];
    let startIdx = 0;

    while (startIdx < allSlots.length) {
      let endIdx = Math.min(allSlots.length, startIdx + maxBlockChars);
      if (endIdx < allSlots.length) {
        // Look back up to 240 chars for the widest silence gap or sentence punctuation
        const searchStart = Math.max(startIdx + Math.floor(maxBlockChars * 0.5), endIdx - 240);
        let bestIdx = endIdx;
        let bestGap = -1;
        for (let i = searchStart; i < endIdx; i++) {
          const gap = allSlots[i]!.startMs - allSlots[i - 1]!.endMs;
          const prevChar = allSlots[i - 1]!.char;
          const punctBonus = /[。！？.!?]/.test(prevChar) ? 500 : 0;
          const score = gap + punctBonus;
          if (score > bestGap) {
            bestGap = score;
            bestIdx = i;
          }
        }
        endIdx = bestIdx;
      }

      const sliceSlots = allSlots.slice(startIdx, endIdx);
      const sliceStartMs = sliceSlots[0]!.startMs;
      const sliceEndMs = sliceSlots[sliceSlots.length - 1]!.endMs;
      const fallbackCues = cues.filter(
        (c) => c.endMs > sliceStartMs && c.startMs < sliceEndMs,
      );
      blocks.push({ slots: sliceSlots, fallbackCues });
      startIdx = endIdx;
    }

    return blocks;
  }

  // Group existing cues into blocks respecting both max chars and large silence gaps
  const blocks: TimelineBlock[] = [];
  let currentCues: SubtitleCue[] = [];
  let currentLen = 0;

  const pushBlock = () => {
    if (currentCues.length === 0) return;
    blocks.push({
      slots: buildCharTimelineFromCues(currentCues),
      fallbackCues: currentCues,
    });
    currentCues = [];
    currentLen = 0;
  };

  for (const cue of cues) {
    const prev = currentCues[currentCues.length - 1];
    const gap = prev ? cue.startMs - prev.endMs : 0;
    if (
      currentCues.length > 0 &&
      (currentLen + cue.zh.length > maxBlockChars || gap >= maxGapSplitMs)
    ) {
      pushBlock();
    }
    currentCues.push(cue);
    currentLen += cue.zh.length;
  }
  pushBlock();

  return blocks;
}

function shouldTripCircuitBreaker(error: unknown): boolean {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    const status =
      typeof record.status === 'number'
        ? record.status
        : typeof record.statusCode === 'number'
          ? record.statusCode
          : typeof record.code === 'number'
            ? record.code
            : undefined;
    if (status === 401 || status === 403 || status === 404 || status === 429) {
      return true;
    }
  }
  if (error instanceof Error) {
    return /\b(429|401|403|404|rate limit|resource_exhausted|quota|api key|not found)\b/i.test(
      error.message,
    );
  }
  return false;
}

@Injectable()
export class SubtitleResegmenterService {
  private readonly logger = new Logger(SubtitleResegmenterService.name);
  private readonly clientFactory: GenAiClientFactory;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(GENAI_CLIENT_FACTORY) clientFactory?: GenAiClientFactory,
  ) {
    this.clientFactory = clientFactory ?? createDefaultGenAiClient;
  }

  private resolveApiKey(byokApiKey?: string): string | null {
    const trimmed = byokApiKey?.trim();
    if (trimmed) return trimmed;
    const envKey = this.configService.get<string>('GEMINI_API_KEY')?.trim();
    return envKey || null;
  }

  async resegment(input: ResegmentInput): Promise<ResegmentResult> {
    if (input.cues.length === 0) {
      return { cues: [], applied: false };
    }

    const apiKey = this.resolveApiKey(input.apiKey);
    if (!apiKey) {
      return { cues: input.cues, applied: false };
    }

    // Use a dedicated fast/high-quota Flash-Lite model by default so sentence segmentation
    // runs in ~1.5-3s and preserves the 20 RPD quota of GEMINI_MODEL (gemini-helium) for translation.
    const model =
      input.model?.trim() ||
      this.configService.get<string>('GEMINI_RESEGMENT_MODEL')?.trim() ||
      DEFAULT_RESEGMENT_MODEL;

    const sampleText = input.cues
      .slice(0, 10)
      .map((c) => c.zh)
      .join(' ');
    const isLatin = isLatinLanguageHint(input.sourceLanguage, sampleText);

    const client = this.clientFactory(apiKey);
    const perBlockTimeoutMs = Math.max(
      1_000,
      input.perBlockTimeoutMs ?? DEFAULT_RESEGMENT_PER_BLOCK_TIMEOUT_MS,
    );
    const startedAt = Date.now();
    const deadline =
      typeof input.totalTimeoutMs === 'number' && input.totalTimeoutMs > 0
        ? startedAt + input.totalTimeoutMs
        : null;
    const maxRetries = input.maxRetries ?? 0;
    const retryBaseDelayMs = input.retryBaseDelayMs ?? 1_000;

    const runUtteranceBatches = async (
      utterances: WordUtterance[],
      modeLabel: string,
    ): Promise<ResegmentResult> => {
      const aiTargets = utterances.filter((u) => u.needsAi);
      if (aiTargets.length === 0) {
        return { cues: input.cues, applied: false };
      }

      const maxBatchChars = isLatin ? 2600 : 1200;
      const batches: WordUtterance[][] = [];
      let currentBatch: WordUtterance[] = [];
      let currentLen = 0;

      for (const utt of aiTargets) {
        if (currentBatch.length > 0 && currentLen + utt.text.length > maxBatchChars) {
          batches.push(currentBatch);
          currentBatch = [];
          currentLen = 0;
        }
        currentBatch.push(utt);
        currentLen += utt.text.length;
      }
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
      }

      const batchInstruction = buildUtteranceBatchInstruction(input.sourceLanguage);
      const concurrency = Math.min(
        batches.length,
        Math.max(1, input.concurrency ?? DEFAULT_RESEGMENT_CONCURRENCY),
      );
      const alignedByUtteranceId = new Map<number, SubtitleCue[]>();
      let nextBatchIdx = 0;
      let appliedUtterances = 0;
      let circuitTripped = false;
      let circuitReason = '';

      const runBatchWorker = async (): Promise<void> => {
        while (true) {
          const batchIdx = nextBatchIdx++;
          if (batchIdx >= batches.length) return;
          if (circuitTripped || (deadline !== null && Date.now() >= deadline)) {
            continue;
          }

          const batch = batches[batchIdx]!;
          const remainingBudgetMs =
            deadline !== null ? Math.max(1_000, deadline - Date.now()) : perBlockTimeoutMs;
          const effectiveTimeoutMs = Math.min(perBlockTimeoutMs, remainingBudgetMs);

          const payload = JSON.stringify({
            utterances: batch.map((u) => ({ id: u.id, text: u.text })),
          });

          try {
            const response = await withExponentialBackoff(
              () =>
                client.interactions.create(
                  {
                    model,
                    system_instruction: batchInstruction,
                    input: payload,
                    store: false,
                    generation_config: { thinking_level: 'minimal' },
                    response_format: {
                      type: 'text',
                      mime_type: 'application/json',
                      schema: RESEGMENT_UTTERANCE_BATCH_SCHEMA,
                    },
                  },
                  {
                    retries: { strategy: 'none' },
                    timeout_ms: effectiveTimeoutMs,
                  },
                ),
              {
                maxRetries,
                baseDelayMs: retryBaseDelayMs,
              },
            );

            const parsedMap = parseUtteranceBatchResponse(response.output_text);
            for (const utt of batch) {
              const sentences = parsedMap.get(utt.id);
              if (!sentences || sentences.length === 0) continue;
              const aligned = alignSentencesToCharTimeline(sentences, utt.slots);
              if (aligned && aligned.length > 0) {
                alignedByUtteranceId.set(utt.id, aligned);
                appliedUtterances++;
              }
            }
          } catch (error: unknown) {
            if (shouldTripCircuitBreaker(error)) {
              circuitTripped = true;
              circuitReason =
                error instanceof Error ? error.message.slice(0, 120) : 'quota/auth error';
            }
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => runBatchWorker()));

      const elapsedMs = Date.now() - startedAt;
      if (circuitTripped) {
        this.logger.warn(
          `Resegment (${modeLabel}) circuit-breaker tripped after ${elapsedMs}ms (${appliedUtterances}/${aiTargets.length} utterances in ${batches.length} batches, model=${model}): ${circuitReason}`,
        );
      } else {
        this.logger.log(
          `Resegment (${modeLabel}) completed in ${elapsedMs}ms (${appliedUtterances}/${aiTargets.length} utterances in ${batches.length} batches, ${utterances.length - aiTargets.length} short untouched, model=${model})`,
        );
      }

      if (appliedUtterances === 0) {
        return { cues: input.cues, applied: false };
      }

      const mergedCues: SubtitleCue[] = [];
      const coveredOriginalIds = new Set<number>();
      for (const utt of utterances) {
        for (const fc of utt.fallbackCues) {
          coveredOriginalIds.add(fc.id);
        }
        const replaced = alignedByUtteranceId.get(utt.id);
        if (replaced && replaced.length > 0) {
          mergedCues.push(...replaced);
        } else if (utt.fallbackCues.length > 0) {
          mergedCues.push(...utt.fallbackCues);
        } else if (utt.slots.length > 0 && utt.text) {
          const startMs = utt.slots[0]!.startMs;
          const endMs = Math.max(startMs + 100, utt.slots[utt.slots.length - 1]!.endMs);
          mergedCues.push({
            id: mergedCues.length + 1,
            startTime: msToSrtTimestamp(startMs),
            endTime: msToSrtTimestamp(endMs),
            startMs,
            endMs,
            zh: utt.text,
          });
        }
      }

      // Defensive invariant: never drop any original cue that fell outside utterance slices
      for (const origCue of input.cues) {
        if (!coveredOriginalIds.has(origCue.id)) {
          const overlapsMerged = mergedCues.some(
            (mc) => Math.min(mc.endMs, origCue.endMs) - Math.max(mc.startMs, origCue.startMs) >= 150,
          );
          if (!overlapsMerged) {
            mergedCues.push(origCue);
          }
        }
      }

      if (mergedCues.length === 0) {
        return { cues: input.cues, applied: false };
      }

      const renumbered = clampOverlappingCues(
        mergedCues
          .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
          .map((cue, idx) => ({
            ...cue,
            id: idx + 1,
          })),
      );

      return {
        cues: renumbered,
        applied: true,
      };
    };

    // Word-level path (automatic ASR): strictly partition at >= 650ms silence pauses,
    // leave short isolated utterances on exact Whisper timing, and batch only long
    // continuous utterances with explicit per-utterance IDs so AI NEVER merges across silence!
    if (input.words && input.words.length > 0) {
      const utterances = splitWordTimelineIntoUtterances(
        input.cues,
        input.words,
        isLatin,
      );
      return runUtteranceBatches(utterances, 'utterance-safe');
    }

    const blocks = splitIntoResegmentBlocks(input.cues, undefined, isLatin);
    if (blocks.length === 0) {
      return { cues: input.cues, applied: false };
    }

    // When a long cue-only video has many silence-separated blocks (> 8), pack them into
    // utterance-id JSON batches (1-3 calls total) so we never trip Gemini Free Tier 15 RPM!
    if (blocks.length > 8) {
      const cueUtterances: WordUtterance[] = blocks
        .map((block, idx) => ({
          id: idx + 1,
          slots: block.slots,
          text: block.slots
            .map((s) => s.char)
            .join('')
            .replace(/\s+/g, ' ')
            .trim(),
          fallbackCues: block.fallbackCues,
          needsAi: true,
        }))
        .filter((u) => u.text.length > 0);
      if (cueUtterances.length > 0) {
        return runUtteranceBatches(cueUtterances, 'cue-batched');
      }
    }

    const systemInstruction = buildResegmentInstruction(input.sourceLanguage);
    const concurrency = Math.min(
      blocks.length,
      Math.max(1, input.concurrency ?? DEFAULT_RESEGMENT_CONCURRENCY),
    );

    const blockResults: SubtitleCue[][] = new Array(blocks.length);
    let nextBlockIdx = 0;
    let appliedBlocks = 0;
    let circuitTripped = false;
    let circuitReason = '';

    const runWorker = async (): Promise<void> => {
      while (true) {
        const blockIdx = nextBlockIdx++;
        if (blockIdx >= blocks.length) return;

        const block = blocks[blockIdx]!;
        if (circuitTripped || (deadline !== null && Date.now() >= deadline)) {
          blockResults[blockIdx] = block.fallbackCues;
          continue;
        }

        const plainBlockText = block.slots
          .map((s) => s.char)
          .join('')
          .replace(/\s+/g, ' ')
          .trim();

        if (!plainBlockText) {
          blockResults[blockIdx] = block.fallbackCues;
          continue;
        }

        const remainingBudgetMs =
          deadline !== null ? Math.max(1_000, deadline - Date.now()) : perBlockTimeoutMs;
        const effectiveTimeoutMs = Math.min(perBlockTimeoutMs, remainingBudgetMs);

        try {
          const response = await withExponentialBackoff(
            () =>
              client.interactions.create(
                {
                  model,
                  system_instruction: systemInstruction,
                  input: plainBlockText,
                  store: false,
                  generation_config: { thinking_level: 'minimal' },
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: RESEGMENT_OUTPUT_SCHEMA,
                  },
                },
                {
                  retries: { strategy: 'none' },
                  timeout_ms: effectiveTimeoutMs,
                },
              ),
            {
              maxRetries,
              baseDelayMs: retryBaseDelayMs,
            },
          );

          const sentences = parseResegmentResponse(response.output_text);
          const aligned = alignSentencesToCharTimeline(sentences, block.slots);
          if (aligned && aligned.length > 0) {
            blockResults[blockIdx] = aligned;
            appliedBlocks++;
          } else {
            blockResults[blockIdx] = block.fallbackCues;
          }
        } catch (error: unknown) {
          if (shouldTripCircuitBreaker(error)) {
            circuitTripped = true;
            circuitReason =
              error instanceof Error ? error.message.slice(0, 120) : 'quota/auth error';
          }
          // Non-fatal: gracefully retain Layer 2 smart-split cues for this block
          blockResults[blockIdx] = block.fallbackCues;
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

    const elapsedMs = Date.now() - startedAt;
    if (circuitTripped) {
      this.logger.warn(
        `Resegment circuit-breaker tripped after ${elapsedMs}ms (${appliedBlocks}/${blocks.length} blocks, model=${model}): ${circuitReason}`,
      );
    } else {
      this.logger.log(
        `Resegment completed in ${elapsedMs}ms (${appliedBlocks}/${blocks.length} blocks, concurrency=${concurrency}, model=${model})`,
      );
    }

    const outputCues = blockResults.flatMap((c) => c ?? []);

    if (appliedBlocks === 0 || outputCues.length === 0) {
      return { cues: input.cues, applied: false };
    }

    const renumbered = clampOverlappingCues(
      outputCues.map((cue, idx) => ({
        ...cue,
        id: idx + 1,
      })),
    );

    return {
      cues: renumbered,
      applied: true,
    };
  }
}
