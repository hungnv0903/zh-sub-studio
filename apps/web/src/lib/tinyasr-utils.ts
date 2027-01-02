import type { SourceLanguage } from './types';

export interface TinyAsrRawWord {
  text: string;
  start: number;
  end: number;
  join?: boolean;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface TinyAsrModelSpec {
  file: string;
  url: string;
  label: string;
  sizeMb: number;
  defaultLangCode: string;
  sourceLang: Exclude<SourceLanguage, 'auto'>;
}

export const TINYASR_HF_BASE =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';

export const TINYASR_VAD_ASSET = {
  file: 'silero_vad.onnx',
  url: `${TINYASR_HF_BASE}silero_vad.onnx.gz`,
  label: 'Silero VAD',
  sizeMb: 1.2,
} as const;

export const TINYASR_LID_ASSET = {
  file: 'tinylid.bin',
  url: `${TINYASR_HF_BASE}tinylid.bin.gz`,
  label: 'TinyLID (Nhận diện ngôn ngữ)',
  sizeMb: 4.1,
} as const;

export const TINYASR_MODEL_SPECS: Record<
  Exclude<SourceLanguage, 'auto'>,
  TinyAsrModelSpec
> = {
  zh: {
    file: 'zh.tzf',
    url: `${TINYASR_HF_BASE}zh.tzf.gz`,
    label: 'Tiếng Trung (Giản thể)',
    sizeMb: 35.5,
    defaultLangCode: 'zh-Hans',
    sourceLang: 'zh',
  },
  vi: {
    file: 'vi.tzf',
    url: `${TINYASR_HF_BASE}vi.tzf.gz`,
    label: 'Tiếng Việt',
    sizeMb: 35.1,
    defaultLangCode: 'vi',
    sourceLang: 'vi',
  },
  en: {
    file: 'en-ru-uk.tzf',
    url: `${TINYASR_HF_BASE}en-ru-uk.tzf.gz`,
    label: 'Tiếng Anh',
    sizeMb: 33.4,
    defaultLangCode: 'en',
    sourceLang: 'en',
  },
};

const PURE_PUNCT_ATTACH_REGEX = /^[，、,。！？；!?;.…]+$/;

export function resolveTinyAsrModelSpec(
  sourceLanguage: SourceLanguage | string,
): TinyAsrModelSpec {
  const normalized = (sourceLanguage || 'zh').trim().toLowerCase();
  if (normalized === 'vi' || normalized === 'vi-vn') {
    return TINYASR_MODEL_SPECS.vi;
  }
  if (normalized === 'en' || normalized === 'en-us' || normalized === 'en-gb') {
    return TINYASR_MODEL_SPECS.en;
  }
  return TINYASR_MODEL_SPECS.zh;
}

/**
 * Converts TinyASR file-decoder JSON word arrays (`{ text, start, end, join? }`)
 * into clean chronological `TranscriptWord[]` compatible with BuSub's subtitle normalizer.
 */
export function convertTinyAsrWordsToWhisperWords(
  rawWords: TinyAsrRawWord[],
): TranscriptWord[] {
  const out: TranscriptWord[] = [];

  for (const item of rawWords) {
    if (!item || typeof item.text !== 'string') continue;
    // Skip paragraph / line break tokens injected by optional tinypar
    if (/^[\r\n\s]+$/.test(item.text)) continue;

    const cleanText = item.text.replace(/[\r\n]+/g, '').trim();
    if (!cleanText) continue;

    const start = Number.isFinite(item.start) ? Math.max(0, item.start) : 0;
    const rawEnd = Number.isFinite(item.end) ? item.end : start;
    const end = rawEnd > start ? rawEnd : start + 0.08;

    const prev = out[out.length - 1];
    const shouldAttach =
      Boolean(prev) &&
      (Boolean(item.join) || PURE_PUNCT_ATTACH_REGEX.test(cleanText)) &&
      start - prev!.end <= 0.25;

    if (shouldAttach && prev) {
      prev.word = `${prev.word}${cleanText}`;
      prev.end = Math.max(prev.end, end);
    } else {
      out.push({ word: cleanText, start, end });
    }
  }

  return out;
}

/**
 * Extracts active speech-only PCM frames (30ms hops louder than noise floor + 12 dB,
 * min -55 dBFS, with 200ms padding) matching TinyASR's official tinylid preprocessing.
 */
export function extractSpeechOnlyPcm(
  samples: Float32Array,
  sampleRate: number = 16000,
): Float32Array {
  const hop = Math.max(160, Math.round(sampleRate * 0.03));
  const nf = Math.floor(samples.length / hop);
  if (nf === 0) return new Float32Array(0);

  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    const base = f * hop;
    for (let i = base; i < base + hop; i++) {
      const v = samples[i]!;
      e += v * v;
    }
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }

  const sortedDb = Array.from(db).sort((a, b) => a - b);
  const floor = sortedDb[Math.floor(nf * 0.1)] ?? -80;
  const thr = Math.max(floor + 12, -55);
  const padFrames = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(nf);

  for (let f = 0; f < nf; f++) {
    if (db[f]! > thr) {
      const lo = Math.max(0, f - padFrames);
      const hi = Math.min(nf - 1, f + padFrames);
      for (let g = lo; g <= hi; g++) {
        keep[g] = 1;
      }
    }
  }

  let keptFrames = 0;
  for (let f = 0; f < nf; f++) {
    if (keep[f]) keptFrames++;
  }

  const out = new Float32Array(keptFrames * hop);
  let cursor = 0;
  for (let f = 0; f < nf; f++) {
    if (keep[f]) {
      out.set(samples.subarray(f * hop, (f + 1) * hop), cursor);
      cursor += hop;
    }
  }
  return out;
}

export function pickDetectedLanguageForBuSub(
  langs: string[],
  probs: Float32Array | number[],
): { lang: Exclude<SourceLanguage, 'auto'>; confidence: number } {
  const supported = new Set<Exclude<SourceLanguage, 'auto'>>(['zh', 'vi', 'en']);
  let bestLang: Exclude<SourceLanguage, 'auto'> | null = null;
  let bestProb = -1;

  for (let i = 0; i < Math.min(langs.length, probs.length); i++) {
    const rawCode = (langs[i] ?? '').split('-')[0]?.toLowerCase() ?? '';
    const prob = probs[i] ?? 0;
    if (
      supported.has(rawCode as Exclude<SourceLanguage, 'auto'>) &&
      prob > bestProb
    ) {
      bestProb = prob;
      bestLang = rawCode as Exclude<SourceLanguage, 'auto'>;
    }
  }

  if (bestLang && bestProb >= 0.15) {
    return { lang: bestLang, confidence: bestProb };
  }
  return { lang: 'zh', confidence: Math.max(0, bestProb) };
}
