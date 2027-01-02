import type {
  SubtitleCue,
  TranslatedOutputItem,
  TranslationChunk,
  TranslationContextItem,
  TranslationPromptItem,
} from './subtitle.types';

export const DEFAULT_CHUNK_SIZE = 40;
export const DEFAULT_CONTEXT_SIZE = 5;

/**
 * Strips trailing commas and single periods from each subtitle line while
 * preserving ellipses (... / …), question marks (?), and exclamation marks (!).
 */
export function stripTrailingSubtitlePunctuation(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      let trimmed = line.trim();
      if (/(\.{2,}|…)$/.test(trimmed)) {
        return trimmed;
      }
      trimmed = trimmed.replace(/[.,，。、]+$/, '').trimEnd();
      return trimmed;
    })
    .join('\n');
}

export function buildTranslationChunks(
  cues: SubtitleCue[],
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): TranslationChunk[] {
  if (chunkSize <= 0) {
    throw new Error('chunkSize must be a positive integer');
  }

  const chunks: TranslationChunk[] = [];

  for (let start = 0; start < cues.length; start += chunkSize) {
    const slice = cues.slice(start, start + chunkSize);
    const items: TranslationPromptItem[] = slice.map((cue) => ({
      id: cue.id,
      zh: cue.zh,
    }));

    chunks.push({
      index: chunks.length,
      items,
      context: [],
    });
  }

  return chunks;
}

export function getContextSlice(
  cues: SubtitleCue[],
  currentStartIndex: number,
  contextSize: number,
  translatedMap: Map<number, string>,
): TranslationContextItem[] {
  if (contextSize <= 0 || currentStartIndex <= 0) {
    return [];
  }

  const from = Math.max(0, currentStartIndex - contextSize);
  const context: TranslationContextItem[] = [];

  for (let i = from; i < currentStartIndex; i++) {
    const cue = cues[i];
    if (!cue) {
      continue;
    }
    const vi = translatedMap.get(cue.id);
    if (vi && vi.trim().length > 0) {
      context.push({
        id: cue.id,
        zh: cue.zh,
        vi,
      });
    }
  }

  return context;
}

export function mergeChunkTranslations(
  expectedItems: TranslationPromptItem[],
  modelOutputs: TranslatedOutputItem[],
): {
  translated: Map<number, string>;
  missingIds: number[];
} {
  const expectedIds = new Set(expectedItems.map((item) => item.id));
  const translated = new Map<number, string>();

  for (const output of modelOutputs) {
    if (!expectedIds.has(output.id)) {
      continue;
    }
    if (translated.has(output.id)) {
      continue;
    }
    const cleaned = stripTrailingSubtitlePunctuation(output.vi.trim());
    if (cleaned.length > 0) {
      translated.set(output.id, cleaned);
    }
  }

  const missingIds = expectedItems
    .map((item) => item.id)
    .filter((id) => !translated.has(id));

  return { translated, missingIds };
}

/**
 * Detects when an LLM collapsed consecutive subtitle lines into fewer outputs and shifted
 * subsequent translations upward into earlier IDs (causing severe audio-subtitle desync).
 * Signature: batch size >= 4 AND either >= 2 contiguous tail IDs are missing OR >= 15% (>= 2) lines dropped.
 */
export function isSuspectedIdShift(
  expectedItems: TranslationPromptItem[],
  modelOutputs: TranslatedOutputItem[],
): boolean {
  if (expectedItems.length < 4) {
    return false;
  }

  const { translated, missingIds } = mergeChunkTranslations(
    expectedItems,
    modelOutputs,
  );
  if (missingIds.length < 2) {
    return false;
  }

  let missingTailCount = 0;
  for (let i = expectedItems.length - 1; i >= 0; i--) {
    const id = expectedItems[i]!.id;
    if (!translated.has(id)) {
      missingTailCount++;
    } else {
      break;
    }
  }

  if (missingTailCount >= 2) {
    return true;
  }

  return missingIds.length / expectedItems.length >= 0.15;
}
