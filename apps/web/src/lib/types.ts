export type SourceLanguage = 'zh' | 'vi' | 'en' | 'auto';
export type TargetLanguage = 'vi' | 'en-US' | 'none';

export const SOURCE_LANGUAGE_LABELS: Record<SourceLanguage, string> = {
  zh: 'Tiếng Trung (ZH)',
  vi: 'Tiếng Việt (VI)',
  en: 'Tiếng Anh (EN)',
  auto: 'Tự nhận diện (Auto)',
};

export const TARGET_LANGUAGE_LABELS: Record<TargetLanguage, string> = {
  vi: 'Dịch sang Tiếng Việt (VI)',
  'en-US': 'Dịch sang Tiếng Anh-Mỹ (en-US)',
  none: 'Chỉ tạo phụ đề gốc (Không dịch)',
};

export function formatProjectLanguageBadge(
  source?: SourceLanguage,
  target?: TargetLanguage,
): string {
  const src = (source ?? 'zh').toUpperCase();
  const tgt = target ?? 'vi';
  if (tgt === 'none') {
    return src === 'AUTO' ? 'AUTO-SUB' : `SUB ${src}`;
  }
  if (tgt === 'en-US') {
    return `${src}→EN`;
  }
  return `${src}→VI`;
}

export type TranslationPresetId =
  | 'xianxia_costume'
  | 'modern_romance'
  | 'douyin_entertainment'
  | 'documentary_tech';

export const TRANSLATION_PRESET_LABELS: Record<TranslationPresetId, string> = {
  xianxia_costume: 'Cổ trang / Tiên hiệp',
  modern_romance: 'Hiện đại / Ngôn tình',
  douyin_entertainment: 'Douyin / Giải trí',
  documentary_tech: 'Tài liệu / Công nghệ',
};

export type ProjectStatus =
  | 'draft'
  | 'queued'
  | 'translating'
  | 'completed'
  | 'failed';

export type LintRuleCode =
  | 'LINE_TOO_LONG'
  | 'CPS_TOO_HIGH'
  | 'TIMESTAMP_OVERLAP'
  | 'UNTRANSLATED_HANZI';

export interface LintIssue {
  cueId: number;
  code: LintRuleCode;
  severity: 'warning' | 'error';
  message: string;
  value?: number;
  limit?: number;
}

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

export interface SeriesItem {
  _id: string;
  title: string;
  preset: TranslationPresetId;
  glossary: GlossaryEntry[];
  pronounRules: PronounRule[];
  updatedAt?: string;
}

import type {
  BlurBoxConfig,
  DubbingConfig,
  OverlayConfig,
  SubtitleStyle,
  VideoEditConfig,
} from './subtitle-style';

export type YoutubeFormat = 'shorts' | 'long';
export type YoutubeTone =
  | 'curiosity'
  | 'storytelling'
  | 'educational'
  | 'entertainment';

export interface YoutubeMetadata {
  titles: string[];
  description: string;
  hashtags: string[];
  tags: string[];
  format: YoutubeFormat;
  tone: YoutubeTone;
  generatedAt: string;
}

export interface StudioConfigSnapshot {
  activePresetId: string;
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  dubbing?: DubbingConfig;
}

export interface ProjectSummary {
  _id: string;
  title: string;
  seriesId?: string;
  originalFilename: string;
  sourceFormat: 'srt' | 'ass' | 'asr';
  encoding: string;
  sourceLanguage?: SourceLanguage;
  targetLanguage?: TargetLanguage;
  preset: TranslationPresetId;
  status: ProjectStatus;
  glossary: GlossaryEntry[];
  pronounRules: PronounRule[];
  lintIssues: LintIssue[];
  missingIds: number[];
  completedChunks: number;
  totalChunks: number;
  studioConfig?: StudioConfigSnapshot;
  youtubeMetadata?: YoutubeMetadata;
  errorMessage?: string;
  updatedAt?: string;
}

export interface ProjectDetail extends ProjectSummary {
  cues: SubtitleCue[];
}

export interface TranslationProgressEvent {
  projectId: string;
  jobId?: string;
  status: ProjectStatus;
  completedChunks: number;
  totalChunks: number;
  percent: number;
  missingIds?: number[];
  errorMessage?: string;
}

export interface RewriteOption {
  style: 'shorter' | 'natural' | 'sino_vietnamese';
  text: string;
}

export interface AuthUser {
  id: string;
  email: string;
  dailyLineLimit: number;
  dailyLinesUsed: number;
  remainingLines?: number;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export type SocialVideoPlatform = 'tiktok' | 'douyin';

export interface SocialVideoQualityOption {
  id: string;
  label: string;
  resolution?: string;
  sizeBytes?: number;
  downloadUrl: string;
}

export interface ResolvedSocialVideo {
  platform: SocialVideoPlatform;
  videoId: string;
  title: string;
  author: string;
  durationSec: number;
  coverUrl: string;
  downloadUrl: string;
  defaultQualityId?: string;
  qualities?: SocialVideoQualityOption[];
  filename: string;
}
