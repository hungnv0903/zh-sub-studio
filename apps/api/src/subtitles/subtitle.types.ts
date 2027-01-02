export type SourceLanguage = 'zh' | 'vi' | 'en' | 'auto';
export type TargetLanguage = 'vi' | 'en-US' | 'none';

export type TranslationPresetId =
  | 'xianxia_costume'
  | 'modern_romance'
  | 'douyin_entertainment'
  | 'documentary_tech';

export interface SubtitleCue {
  id: number;
  startTime: string;
  endTime: string;
  startMs: number;
  endMs: number;
  zh: string;
  vi?: string;
  disabled?: boolean;
}

export interface DecodedSubtitleBuffer {
  text: string;
  encoding: string;
}

export interface ParsedSrtResult {
  cues: SubtitleCue[];
  encoding: string;
}

export type LintSeverity = 'warning' | 'error';

export type LintRuleCode =
  | 'LINE_TOO_LONG'
  | 'CPS_TOO_HIGH'
  | 'TIMESTAMP_OVERLAP'
  | 'UNTRANSLATED_HANZI';

export interface LintIssue {
  cueId: number;
  code: LintRuleCode;
  severity: LintSeverity;
  message: string;
  value?: number;
  limit?: number;
}

export interface LinterOptions {
  maxLineLength?: number;
  maxCps?: number;
  allowHanzi?: boolean;
}

export interface GlossaryEntry {
  source: string;
  target: string;
  category?: 'character' | 'location' | 'title' | 'term';
  note?: string;
}

export interface PronounRule {
  speaker: string;
  listener: string;
  selfPronoun: string;
  addressPronoun: string;
}

export interface TranslationPromptItem {
  id: number;
  zh: string;
}

export interface TranslationContextItem {
  id: number;
  zh: string;
  vi: string;
}

export interface TranslatedOutputItem {
  id: number;
  vi: string;
}

export interface TranslationChunk {
  index: number;
  items: TranslationPromptItem[];
  context: TranslationContextItem[];
}

export interface TranslationOptions {
  preset: TranslationPresetId;
  sourceLanguage?: SourceLanguage;
  targetLanguage?: TargetLanguage;
  videoTitle?: string;
  sourceFormat?: 'srt' | 'ass' | 'asr';
  glossary?: GlossaryEntry[];
  pronounRules?: PronounRule[];
  chunkSize?: number;
  contextSize?: number;
  apiKey?: string;
  model?: string;
  rateLimitMs?: number;
  maxRetries?: number;
  maxMissingRetries?: number;
  retryBaseDelayMs?: number;
  onChunkProgress?: (completed: number, total: number) => void;
  onChunkTranslated?: (partial: {
    completedChunks: number;
    totalChunks: number;
    translatedMap: Map<number, string>;
  }) => void | Promise<void>;
}

export interface TranslationResult {
  cues: SubtitleCue[];
  missingIds: number[];
  chunkCount: number;
  model: string;
}

export interface GlossaryExtractionOptions {
  preset?: TranslationPresetId;
  sourceLanguage?: SourceLanguage;
  targetLanguage?: TargetLanguage;
  maxEntries?: number;
  apiKey?: string;
  model?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}
