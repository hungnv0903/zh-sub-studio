import type { SubtitleCue } from './types';

export type SubtitleAnimation = 'none' | 'fade' | 'pop' | 'karaoke';

export interface SubtitleStyle {
  fontFamily: string;
  fontSizeRatio: number;
  color: string;
  strokeColor: string;
  strokeWidthRatio: number;
  shadowColor: string;
  shadowBlurRatio: number;
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  bold: boolean;
  positionX: number;
  positionY: number;
  animation?: SubtitleAnimation;
  highlightColor?: string;
}

export type CoverBoxMode = 'blur' | 'solid';

export interface BlurBoxConfig {
  enabled: boolean;
  mode: CoverBoxMode;
  x: number;
  y: number;
  width: number;
  height: number;
  blurStrength: number;
  solidColor: string;
  solidOpacity: number;
}

export type AspectRatioPreset = 'original' | '16:9' | '9:16' | '1:1';
export type VideoBackgroundMode = 'black' | 'blur';
export type VideoColorPresetId =
  | 'original'
  | 'vivid'
  | 'cinematic'
  | 'douyin'
  | 'soft'
  | 'bw';

export interface VideoColorPreset {
  id: VideoColorPresetId;
  label: string;
  brightness: number;
  contrast: number;
  saturation: number;
}

export const VIDEO_COLOR_PRESETS: VideoColorPreset[] = [
  { id: 'original', label: 'Gốc', brightness: 1, contrast: 1, saturation: 1 },
  { id: 'vivid', label: 'Tươi sáng', brightness: 1.06, contrast: 1.08, saturation: 1.25 },
  { id: 'cinematic', label: 'Điện ảnh', brightness: 0.95, contrast: 1.18, saturation: 0.85 },
  { id: 'douyin', label: 'Sắc nét', brightness: 1.04, contrast: 1.22, saturation: 1.18 },
  { id: 'soft', label: 'Nhẹ nhàng', brightness: 1.08, contrast: 0.94, saturation: 0.92 },
  { id: 'bw', label: 'Đen trắng', brightness: 1.02, contrast: 1.18, saturation: 0 },
];

export interface VideoEditConfig {
  aspectRatio: AspectRatioPreset;
  trimStartMs: number;
  trimEndMs: number | null;
  volume: number;
  muted: boolean;
  backgroundMode?: VideoBackgroundMode;
  flipHorizontal?: boolean;
  zoom?: number;
  colorPreset?: VideoColorPresetId;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  fadeInOut?: boolean;
}

export function buildVideoCssFilter(videoEdit: VideoEditConfig): string {
  const b = clamp(videoEdit.brightness ?? 1, 0.6, 1.5);
  const c = clamp(videoEdit.contrast ?? 1, 0.6, 1.6);
  const s = clamp(videoEdit.saturation ?? 1, 0, 2);
  if (
    Math.abs(b - 1) < 0.005 &&
    Math.abs(c - 1) < 0.005 &&
    Math.abs(s - 1) < 0.005
  ) {
    return 'none';
  }
  return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)}) saturate(${s.toFixed(2)})`;
}

export interface OverlayConfig {
  titleText: string;
  titleY: number;
  titleColor: string;
  titleBgColor: string;
  titleBgOpacity: number;
  logoX: number;
  logoY: number;
  logoScale: number;
  logoOpacity: number;
}

export type DubbingAudioMode = 'ducking' | 'mix' | 'replace';

export interface DubbingConfig {
  enabled: boolean;
  voiceId: string;
  ratePercent: number;
  pitchHz: number;
  dubVolume: number;
  originalVolume: number;
  autoFit: boolean;
  audioMode: DubbingAudioMode;
}

export interface DubbingVoicePreset {
  id: string;
  label: string;
  description: string;
  gender: 'female' | 'male';
  locale: 'vi-VN' | 'en-US';
  provider: 'edge' | 'google';
  defaultRatePercent: number;
  defaultPitchHz: number;
}

export const DUBBING_VOICE_PRESETS: DubbingVoicePreset[] = [
  {
    id: 'google_vi_female',
    label: 'Chị Google — Nữ ổn định (Siêu nhanh)',
    description: 'Miễn phí, ổn định 100%, không bị giới hạn tốc độ hàng loạt',
    gender: 'female',
    locale: 'vi-VN',
    provider: 'google',
    defaultRatePercent: 5,
    defaultPitchHz: 0,
  },
  {
    id: 'hoaimy_natural',
    label: 'Hoài My — Nữ tự nhiên',
    description: 'Mềm mại, tự nhiên cho vlog & đời sống (Azure / Edge-TTS)',
    gender: 'female',
    locale: 'vi-VN',
    provider: 'edge',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'hoaimy_review',
    label: 'Hoài My — Nữ review nhanh',
    description: 'Giọng sáng, nhịp nhanh cho Douyin & TikTok (Azure / Edge-TTS)',
    gender: 'female',
    locale: 'vi-VN',
    provider: 'edge',
    defaultRatePercent: 10,
    defaultPitchHz: 6,
  },
  {
    id: 'namminh_warm',
    label: 'Nam Minh — Nam trầm ấm',
    description: 'Chuẩn review phim, phân tích & tài liệu (Azure / Edge-TTS)',
    gender: 'male',
    locale: 'vi-VN',
    provider: 'edge',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'namminh_drama',
    label: 'Nam Minh — Nam kể chuyện',
    description: 'Giọng trầm sâu cho cổ trang & kịch tính (Azure / Edge-TTS)',
    gender: 'male',
    locale: 'vi-VN',
    provider: 'edge',
    defaultRatePercent: 5,
    defaultPitchHz: -8,
  },
  {
    id: 'en_us_jenny',
    label: 'Jenny (US) — Nữ tự nhiên',
    description: 'Giọng Anh-Mỹ mềm mại, chuẩn vlog & đời sống (Azure / Edge-TTS)',
    gender: 'female',
    locale: 'en-US',
    provider: 'edge',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'en_us_aria',
    label: 'Aria (US) — Nữ review năng động',
    description: 'Giọng Anh-Mỹ sáng, cuốn hút cho TikTok & YouTube Shorts',
    gender: 'female',
    locale: 'en-US',
    provider: 'edge',
    defaultRatePercent: 8,
    defaultPitchHz: 4,
  },
  {
    id: 'en_us_guy',
    label: 'Guy (US) — Nam kể chuyện / Review',
    description: 'Giọng nam Mỹ trầm ấm, cực hợp review phim & giải thích',
    gender: 'male',
    locale: 'en-US',
    provider: 'edge',
    defaultRatePercent: 0,
    defaultPitchHz: 0,
  },
  {
    id: 'en_us_davis',
    label: 'Davis (US) — Nam trầm điện ảnh',
    description: 'Giọng nam Mỹ sâu lắng, phù hợp phim kịch tính & tài liệu',
    gender: 'male',
    locale: 'en-US',
    provider: 'edge',
    defaultRatePercent: 0,
    defaultPitchHz: -4,
  },
  {
    id: 'google_en_female',
    label: 'Google (US) — Nữ ổn định (Siêu nhanh)',
    description: 'Miễn phí 100%, không bị giới hạn tốc độ, ổn định cho video dài',
    gender: 'female',
    locale: 'en-US',
    provider: 'google',
    defaultRatePercent: 5,
    defaultPitchHz: 0,
  },
];

export const DEFAULT_DUBBING_CONFIG: DubbingConfig = {
  enabled: false,
  voiceId: 'hoaimy_natural',
  ratePercent: 0,
  pitchHz: 0,
  dubVolume: 1,
  originalVolume: 0.2,
  autoFit: true,
  audioMode: 'ducking',
};

export function resolveDubbingLocaleForProject(
  sourceLanguage?: string,
  targetLanguage?: string,
): 'vi-VN' | 'en-US' | 'all' {
  if (targetLanguage === 'en-US') return 'en-US';
  if (targetLanguage === 'vi') return 'vi-VN';
  if (targetLanguage === 'none') {
    if (sourceLanguage === 'en') return 'en-US';
    if (sourceLanguage === 'vi') return 'vi-VN';
    return 'all';
  }
  return 'vi-VN';
}

export function getVoicesForProject(
  sourceLanguage?: string,
  targetLanguage?: string,
): DubbingVoicePreset[] {
  const locale = resolveDubbingLocaleForProject(sourceLanguage, targetLanguage);
  if (locale === 'all') {
    return DUBBING_VOICE_PRESETS;
  }
  return DUBBING_VOICE_PRESETS.filter((v) => v.locale === locale);
}

export interface SubtitleStylePreset {
  id: string;
  label: string;
  badge: string;
  style: SubtitleStyle;
}

// Default cover box automatically initialized at bottom 20% to mask original Chinese hardsubs
export const DEFAULT_BLUR_BOX: BlurBoxConfig = {
  enabled: true,
  mode: 'blur',
  x: 0.05,
  y: 0.78,
  width: 0.9,
  height: 0.2,
  blurStrength: 18,
  solidColor: '#000000',
  solidOpacity: 0.85,
};

export const DEFAULT_VIDEO_EDIT: VideoEditConfig = {
  aspectRatio: 'original',
  trimStartMs: 0,
  trimEndMs: null,
  volume: 1,
  muted: false,
  backgroundMode: 'black',
  flipHorizontal: false,
  zoom: 1,
  colorPreset: 'original',
  brightness: 1,
  contrast: 1,
  saturation: 1,
  fadeInOut: false,
};

export const DEFAULT_OVERLAY_CONFIG: OverlayConfig = {
  titleText: '',
  titleY: 0.08,
  titleColor: '#FFFFFF',
  titleBgColor: '#000000',
  titleBgOpacity: 0.65,
  logoX: 0.86,
  logoY: 0.08,
  logoScale: 0.12,
  logoOpacity: 0.9,
};

export const STYLE_PRESETS: SubtitleStylePreset[] = [
  {
    id: 'tiktok_yellow',
    label: 'TikTok Vàng',
    badge: 'Hot',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.052,
      color: '#FFE600',
      strokeColor: '#000000',
      strokeWidthRatio: 0.006,
      shadowColor: '#000000',
      shadowBlurRatio: 0.004,
      backgroundEnabled: false,
      backgroundColor: '#000000',
      backgroundOpacity: 0.65,
      bold: true,
      positionX: 0.5,
      positionY: 0.86,
    },
  },
  {
    id: 'douyin_box',
    label: 'Douyin Hộp Mờ',
    badge: 'Reup',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.048,
      color: '#FFFFFF',
      strokeColor: '#000000',
      strokeWidthRatio: 0.002,
      shadowColor: '#000000',
      shadowBlurRatio: 0.002,
      backgroundEnabled: true,
      backgroundColor: '#000000',
      backgroundOpacity: 0.72,
      bold: true,
      positionX: 0.5,
      positionY: 0.86,
    },
  },
  {
    id: 'movie_review',
    label: 'Review Phim',
    badge: 'Review',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.05,
      color: '#FFFFFF',
      strokeColor: '#111827',
      strokeWidthRatio: 0.005,
      shadowColor: '#000000',
      shadowBlurRatio: 0.005,
      backgroundEnabled: false,
      backgroundColor: '#000000',
      backgroundOpacity: 0.5,
      bold: true,
      positionX: 0.5,
      positionY: 0.88,
    },
  },
  {
    id: 'xianxia_classic',
    label: 'Cổ Trang',
    badge: 'Fansub',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.046,
      color: '#FEF3C7',
      strokeColor: '#292524',
      strokeWidthRatio: 0.004,
      shadowColor: '#000000',
      shadowBlurRatio: 0.004,
      backgroundEnabled: false,
      backgroundColor: '#000000',
      backgroundOpacity: 0.5,
      bold: false,
      positionX: 0.5,
      positionY: 0.88,
    },
  },
  {
    id: 'neon_shorts',
    label: 'Shorts Neon',
    badge: 'Trend',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.054,
      color: '#34D399',
      strokeColor: '#022C22',
      strokeWidthRatio: 0.006,
      shadowColor: '#000000',
      shadowBlurRatio: 0.004,
      backgroundEnabled: false,
      backgroundColor: '#000000',
      backgroundOpacity: 0.6,
      bold: true,
      positionX: 0.5,
      positionY: 0.84,
    },
  },
  {
    id: 'drama_red_box',
    label: 'Drama Hộp Đỏ',
    badge: 'Viral',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.048,
      color: '#FFFFFF',
      strokeColor: '#7F1D1D',
      strokeWidthRatio: 0.002,
      shadowColor: '#000000',
      shadowBlurRatio: 0.002,
      backgroundEnabled: true,
      backgroundColor: '#B91C1C',
      backgroundOpacity: 0.88,
      bold: true,
      positionX: 0.5,
      positionY: 0.84,
    },
  },
  {
    id: 'minimal_clean',
    label: 'Tối Giản',
    badge: 'Clean',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.042,
      color: '#F8FAFC',
      strokeColor: '#0F172A',
      strokeWidthRatio: 0.003,
      shadowColor: '#000000',
      shadowBlurRatio: 0.003,
      backgroundEnabled: false,
      backgroundColor: '#0F172A',
      backgroundOpacity: 0.5,
      bold: false,
      positionX: 0.5,
      positionY: 0.9,
    },
  },
  {
    id: 'podcast_bold',
    label: 'Podcast Lớn',
    badge: 'Clip',
    style: {
      fontFamily: 'Arial',
      fontSizeRatio: 0.06,
      color: '#FDE047',
      strokeColor: '#000000',
      strokeWidthRatio: 0.005,
      shadowColor: '#000000',
      shadowBlurRatio: 0.004,
      backgroundEnabled: true,
      backgroundColor: '#09090B',
      backgroundOpacity: 0.78,
      bold: true,
      positionX: 0.5,
      positionY: 0.8,
    },
  },
];

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = STYLE_PRESETS[0]!.style;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function makeEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

export function resolveOutputDimensions(
  sourceWidth: number,
  sourceHeight: number,
  aspectRatio: AspectRatioPreset,
): { width: number; height: number } {
  if (aspectRatio === '9:16') return { width: 1080, height: 1920 };
  if (aspectRatio === '16:9') return { width: 1920, height: 1080 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  return {
    width: makeEven(Math.max(320, sourceWidth)),
    height: makeEven(Math.max(240, sourceHeight)),
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0]! + clean[0]!, 16),
      g: parseInt(clean[1]! + clean[1]!, 16),
      b: parseInt(clean[2]! + clean[2]!, 16),
    };
  }
  const num = parseInt(clean.padEnd(6, '0').slice(0, 6), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function hexToRgba(hex: string, opacity: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(opacity, 0, 1).toFixed(2)})`;
}

export function hexToAssColor(hex: string, opacity: number = 1): string {
  const { r, g, b } = hexToRgb(hex);
  const alpha = Math.round((1 - clamp(opacity, 0, 1)) * 255);
  return `&H${alpha.toString(16).padStart(2, '0').toUpperCase()}${b
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()}${g.toString(16).padStart(2, '0').toUpperCase()}${r
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()}`;
}

function hexToFfmpegColor(hex: string, opacity: number = 1): string {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  return `0x${clean}@${clamp(opacity, 0, 1).toFixed(2)}`;
}

export function parseHighlightedText(
  text: string,
): Array<{ text: string; highlighted: boolean }> {
  const parts: Array<{ text: string; highlighted: boolean }> = [];
  const regex = /\*([^*]+)\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({
        text: text.slice(lastIndex, match.index),
        highlighted: false,
      });
    }
    if (match[1]) {
      parts.push({ text: match[1], highlighted: true });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push({ text: text.slice(lastIndex), highlighted: false });
  }

  return parts;
}

/**
 * Word-boundary auto-wrapper that fits subtitle lines inside `maxWidth`
 * based on exact measured width (Canvas) or estimated width (ASS export),
 * while preserving explicit line breaks and `*highlight*` spans across wraps.
 */
function wrapSubtitleLines(
  text: string,
  maxWidth: number,
  measureWidth: (plain: string) => number,
): string[] {
  const safeMax = Math.max(40, maxWidth);
  const paragraphs = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const wrapped: string[] = [];

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) {
      wrapped.push('');
      continue;
    }

    const plainPara = trimmedPara.replace(/\*([^*]+)\*/g, '$1');
    if (measureWidth(plainPara) <= safeMax) {
      wrapped.push(trimmedPara);
      continue;
    }

    // Tokenize into words preserving any `*` highlight markers
    const words = trimmedPara.split(/\s+/);
    let currentLine = '';
    let highlightOpen = false;

    const countUnpairedStars = (token: string): number =>
      (token.match(/\*/g) ?? []).length;

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      const candidatePlain = candidate.replace(/\*/g, '');

      if (currentLine && measureWidth(candidatePlain) > safeMax) {
        wrapped.push(highlightOpen ? `${currentLine}*` : currentLine);
        currentLine = highlightOpen ? `*${word}` : word;
      } else {
        currentLine = candidate;
      }

      if (countUnpairedStars(word) % 2 === 1) {
        highlightOpen = !highlightOpen;
      }
    }

    if (currentLine) {
      wrapped.push(currentLine);
    }
  }

  return wrapped;
}

export function drawSubtitleOnCanvas(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  canvasWidth: number,
  canvasHeight: number,
  style: SubtitleStyle,
  overlay?: OverlayConfig,
  cueProgress: number = 0.5,
  options?: { skipTitle?: boolean },
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (canvasWidth <= 0 || canvasHeight <= 0) {
    return;
  }

  // Optional pinned header title
  if (!options?.skipTitle && overlay && overlay.titleText.trim().length > 0) {
    const titleFontSize = Math.max(12, Math.round(canvasHeight * 0.042));
    ctx.save();
    ctx.font = `700 ${titleFontSize}px ${style.fontFamily}, "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleY = canvasHeight * clamp(overlay.titleY, 0.04, 0.3);
    const titlePadX = titleFontSize * 0.6;
    const titlePadY = titleFontSize * 0.28;
    const titleLineH = titleFontSize * 1.24;
    const maxTitleW = Math.max(80, canvasWidth * 0.88 - titlePadX * 2);
    const titleLines = wrapSubtitleLines(overlay.titleText, maxTitleW, (s) =>
      ctx.measureText(s).width,
    );
    const titleW = titleLines.reduce(
      (max, l) => Math.max(max, ctx.measureText(l).width),
      0,
    );
    const totalTitleH = titleLines.length * titleLineH;

    ctx.fillStyle = hexToRgba(overlay.titleBgColor, overlay.titleBgOpacity);
    ctx.beginPath();
    ctx.roundRect(
      canvasWidth / 2 - titleW / 2 - titlePadX,
      titleY - totalTitleH / 2 - titlePadY,
      titleW + titlePadX * 2,
      totalTitleH + titlePadY * 2,
      10,
    );
    ctx.fill();
    ctx.fillStyle = overlay.titleColor;
    const firstTitleY = titleY - totalTitleH / 2 + titleLineH / 2;
    titleLines.forEach((line, i) => {
      ctx.fillText(line, canvasWidth / 2, firstTitleY + i * titleLineH);
    });
    ctx.restore();
  }

  if (!text.trim()) {
    return;
  }

  const fontSize = Math.max(12, Math.round(canvasHeight * style.fontSizeRatio));
  const strokeWidth = Math.max(0, canvasHeight * style.strokeWidthRatio);
  const shadowBlur = Math.max(0, canvasHeight * style.shadowBlurRatio);
  const lineHeight = fontSize * 1.28;
  const paddingX = fontSize * 0.45;
  const paddingY = fontSize * 0.22;

  ctx.save();
  ctx.font = `${style.bold ? '700' : '400'} ${fontSize}px ${style.fontFamily}, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const maxSubWidth = Math.max(
    80,
    canvasWidth * 0.86 - (style.backgroundEnabled ? paddingX * 2 : 0),
  );
  const lines = wrapSubtitleLines(text, maxSubWidth, (s) => ctx.measureText(s).width);
  const plainLines = lines.map((line) => line.replace(/\*([^*]+)\*/g, '$1'));
  const maxWidth = plainLines.reduce(
    (max, line) => Math.max(max, ctx.measureText(line).width),
    0,
  );
  const totalHeight = lines.length * lineHeight;
  const centerX = canvasWidth * clamp(style.positionX, 0.05, 0.95);
  const centerY = canvasHeight * clamp(style.positionY, 0.05, 0.95);

  const anim = style.animation ?? 'none';
  const progress = clamp(cueProgress, 0, 1);

  if (anim === 'fade') {
    const fadeIn = Math.min(1, progress / 0.16);
    const fadeOut = Math.min(1, (1 - progress) / 0.14);
    ctx.globalAlpha = Math.max(0.05, Math.min(fadeIn, fadeOut));
  } else if (anim === 'pop') {
    const scale =
      progress < 0.12
        ? 0.9 + (progress / 0.12) * 0.2
        : progress < 0.22
          ? 1.1 - ((progress - 0.12) / 0.1) * 0.1
          : 1;
    ctx.translate(centerX, centerY);
    ctx.scale(scale, scale);
    ctx.translate(-centerX, -centerY);
  }

  if (style.backgroundEnabled) {
    const boxX = centerX - maxWidth / 2 - paddingX;
    const boxY = centerY - totalHeight / 2 - paddingY;
    const boxW = maxWidth + paddingX * 2;
    const boxH = totalHeight + paddingY * 2;
    const radius = Math.min(10, fontSize * 0.24);

    ctx.fillStyle = hexToRgba(style.backgroundColor, style.backgroundOpacity);
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
    ctx.fill();
  }

  const firstLineY = centerY - totalHeight / 2 + lineHeight / 2;
  const highlightHex = style.highlightColor ?? '#22D3EE';

  lines.forEach((line, idx) => {
    const y = firstLineY + idx * lineHeight;
    const plainLine = plainLines[idx] ?? line;
    const segments = parseHighlightedText(line);
    const lineWidth = ctx.measureText(plainLine).width;

    if (shadowBlur > 0 && !style.backgroundEnabled) {
      ctx.shadowColor = style.shadowColor;
      ctx.shadowBlur = shadowBlur * 2;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, shadowBlur * 0.35);
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }

    if (strokeWidth > 0 && !style.backgroundEnabled) {
      ctx.lineWidth = strokeWidth * 2;
      ctx.strokeStyle = style.strokeColor;
      ctx.strokeText(plainLine, centerX, y);
    }

    if (anim === 'karaoke') {
      const words = plainLine.split(/(\s+)/);
      const activeWordCount = Math.ceil(
        progress * words.filter((w) => w.trim().length > 0).length,
      );
      let wordCursor = 0;
      let x = centerX - lineWidth / 2;
      ctx.textAlign = 'left';
      for (const token of words) {
        const w = ctx.measureText(token).width;
        const isSpoken = token.trim().length > 0 && wordCursor < activeWordCount;
        if (token.trim().length > 0) wordCursor++;
        ctx.fillStyle = isSpoken ? highlightHex : style.color;
        ctx.fillText(token, x, y);
        x += w;
      }
      ctx.textAlign = 'center';
    } else if (segments.some((s) => s.highlighted)) {
      let x = centerX - lineWidth / 2;
      ctx.textAlign = 'left';
      for (const seg of segments) {
        const w = ctx.measureText(seg.text).width;
        ctx.fillStyle = seg.highlighted ? highlightHex : style.color;
        ctx.fillText(seg.text, x, y);
        x += w;
      }
      ctx.textAlign = 'center';
    } else {
      ctx.fillStyle = style.color;
      ctx.fillText(plainLine, centerX, y);
    }
  });

  ctx.restore();
}

function msToAssTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const centiseconds = Math.floor((safe % 1000) / 10);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}

export function generateStyledAss(
  cues: SubtitleCue[],
  style: SubtitleStyle,
  videoWidth: number = 1920,
  videoHeight: number = 1080,
  title: string = 'BuSub',
  options?: {
    trimStartMs?: number;
    trimEndMs?: number | null;
    overlay?: OverlayConfig;
    fontFamilyOverride?: string;
  },
): string {
  const safeW = Math.max(320, Math.round(videoWidth));
  const safeH = Math.max(240, Math.round(videoHeight));
  const trimStart = Math.max(0, options?.trimStartMs ?? 0);
  const trimEnd = options?.trimEndMs ?? null;
  const resolvedFontFamily =
    options?.fontFamilyOverride?.trim() || style.fontFamily;

  const fontSize = Math.max(14, Math.round(safeH * style.fontSizeRatio));
  const outline = style.backgroundEnabled
    ? Math.max(4, Math.round(fontSize * 0.28))
    : Math.max(0, Math.round(safeH * style.strokeWidthRatio));
  const shadow = style.backgroundEnabled
    ? 0
    : Math.max(0, Math.round(safeH * style.shadowBlurRatio * 0.8));

  const primaryColour = hexToAssColor(style.color, 1);
  const outlineColour = style.backgroundEnabled
    ? hexToAssColor(style.backgroundColor, style.backgroundOpacity)
    : hexToAssColor(style.strokeColor, 1);
  const backColour = hexToAssColor(
    style.backgroundEnabled ? style.backgroundColor : style.shadowColor,
    style.backgroundEnabled ? style.backgroundOpacity : 0.7,
  );
  const borderStyle = style.backgroundEnabled ? 3 : 1;
  const boldFlag = style.bold ? -1 : 0;

  const posX = Math.round(safeW * clamp(style.positionX, 0.05, 0.95));
  const posY = Math.round(safeH * clamp(style.positionY, 0.05, 0.95));

  const marginH = Math.round(safeW * 0.06);
  const styles = [
    `Style: Default,${resolvedFontFamily},${fontSize},${primaryColour},&H000000FF,${outlineColour},${backColour},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},5,${marginH},${marginH},20,1`,
  ];

  const overlay = options?.overlay;
  if (overlay && overlay.titleText.trim().length > 0) {
    const titleSize = Math.max(14, Math.round(safeH * 0.042));
    styles.push(
      `Style: Title,${resolvedFontFamily},${titleSize},${hexToAssColor(overlay.titleColor, 1)},&H000000FF,${hexToAssColor(overlay.titleBgColor, overlay.titleBgOpacity)},${hexToAssColor(overlay.titleBgColor, overlay.titleBgOpacity)},-1,0,0,0,100,100,0,0,3,${Math.max(4, Math.round(titleSize * 0.25))},0,5,${marginH},${marginH},20,1`,
    );
  }

  const header = [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    `PlayResX: ${safeW}`,
    `PlayResY: ${safeH}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const dialogues: string[] = [];

  if (overlay && overlay.titleText.trim().length > 0) {
    const titleY = Math.round(safeH * clamp(overlay.titleY, 0.04, 0.3));
    const maxEnd =
      trimEnd !== null && trimEnd > trimStart
        ? trimEnd - trimStart
        : Math.max(...cues.map((c) => c.endMs - trimStart), 3_600_000);
    dialogues.push(
      `Dialogue: 1,0:00:00.00,${msToAssTimestamp(maxEnd)},Title,,0,0,0,,{\\an5\\pos(${Math.round(safeW / 2)},${titleY})}${overlay.titleText.replace(/\n/g, '\\N')}`,
    );
  }

  const anim = style.animation ?? 'none';
  const highlightAss = hexToAssColor(style.highlightColor ?? '#22D3EE', 1);
  const primaryAss = hexToAssColor(style.color, 1);

  for (const cue of cues) {
    if (cue.disabled) continue;
    if (trimEnd !== null && cue.startMs >= trimEnd) continue;
    if (cue.endMs <= trimStart) continue;

    const adjStart = Math.max(0, cue.startMs - trimStart);
    const adjEnd = Math.max(
      adjStart + 100,
      (trimEnd !== null ? Math.min(cue.endMs, trimEnd) : cue.endMs) - trimStart,
    );
    const durationCs = Math.max(10, Math.round((adjEnd - adjStart) / 10));
    const raw = cue.vi !== undefined && cue.vi.trim().length > 0 ? cue.vi : cue.zh;
    const avgCharWidth = Math.max(6, fontSize * 0.56);
    const maxLineWidth = Math.max(80, safeW * 0.86 - (style.backgroundEnabled ? outline * 2 : 0));
    const escapedLines = wrapSubtitleLines(raw, maxLineWidth, (s) => s.length * avgCharWidth).join('\n');

    let animTag = '';
    let formattedText: string;

    if (anim === 'fade') {
      animTag = '\\fad(180,150)';
    } else if (anim === 'pop') {
      animTag = '\\t(0,140,\\fscx108\\fscy108)\\t(140,260,\\fscx100\\fscy100)';
    }

    if (anim === 'karaoke') {
      const plain = escapedLines.replace(/\*([^*]+)\*/g, '$1');
      const words = plain.split(/(\s+)/);
      const nonEmpty = words.filter((w) => w.trim().length > 0).length || 1;
      const csPerWord = Math.max(5, Math.floor(durationCs / nonEmpty));
      formattedText = words
        .map((token) =>
          token === '\n'
            ? '\\N'
            : token.trim().length > 0
              ? `{\\k${csPerWord}}${token}`
              : token,
        )
        .join('');
    } else {
      formattedText = escapedLines
        .replace(/\*([^*]+)\*/g, `{\\c${highlightAss}}$1{\\c${primaryAss}}`)
        .replace(/\n/g, '\\N');
    }

    dialogues.push(
      `Dialogue: 0,${msToAssTimestamp(adjStart)},${msToAssTimestamp(adjEnd)},Default,,0,0,0,,{\\an5\\pos(${posX},${posY})${animTag}}${formattedText}`,
    );
  }

  return [...header, ...dialogues].join('\n') + '\n';
}

export interface FfmpegDuckedInterval {
  startMs: number;
  endMs: number;
}

/**
 * Builds an FFmpeg `volume` filter using the exact union speech envelope
 * (original subtitle cues U AI dubbing clips) with 280ms smooth linear ramps.
 * Guarantees 100% Preview-Export parity and eliminates original-voice spikes
 * when Vietnamese dubbing finishes earlier than the original speaker.
 */
export function buildFfmpegDuckingVolumeFilter(params: {
  inputLabel: string;
  outputLabel: string;
  duckedIntervals?: FfmpegDuckedInterval[];
  duckedVolume: number;
  normalVolume: number;
  trimStartMs?: number;
  rampSec?: number;
}): string {
  const {
    inputLabel,
    outputLabel,
    duckedIntervals,
    duckedVolume,
    normalVolume,
    trimStartMs = 0,
    rampSec = 0.28,
  } = params;

  const duck = clamp(duckedVolume, 0, 1);
  const norm = clamp(normalVolume, 0, 2);
  if (Math.abs(norm - duck) < 0.01) {
    return `${inputLabel}volume=${duck.toFixed(2)}${outputLabel}`;
  }

  const shifted = (duckedIntervals ?? [])
    .map((iv) => ({
      s: Math.max(0, (iv.startMs - trimStartMs) / 1000),
      e: (iv.endMs - trimStartMs) / 1000,
    }))
    .filter((iv) => iv.e > 0.05);

  if (shifted.length === 0) {
    return `${inputLabel}volume=${norm.toFixed(2)}${outputLabel}`;
  }

  // Cap total intervals to keep FFmpeg expression compact even on very long videos
  const compact = shifted.slice();
  while (compact.length > 20) {
    let bestIdx = 0;
    let smallestGap = Infinity;
    for (let i = 0; i < compact.length - 1; i++) {
      const gap = compact[i + 1]!.s - compact[i]!.e;
      if (gap < smallestGap) {
        smallestGap = gap;
        bestIdx = i;
      }
    }
    compact.splice(bestIdx, 2, {
      s: compact[bestIdx]!.s,
      e: Math.max(compact[bestIdx]!.e, compact[bestIdx + 1]!.e),
    });
  }

  const r = rampSec.toFixed(2);
  const terms = compact.map(({ s, e }) => {
    const sStart = (s - rampSec).toFixed(2);
    const eEnd = (e + rampSec).toFixed(2);
    return `clip((t-(${sStart}))/${r},0,1)*clip(((${eEnd})-t)/${r},0,1)`;
  });
  const maskExpr = terms.length === 1 ? terms[0]! : `min(1,${terms.join('+')})`;
  const delta = (norm - duck).toFixed(2);
  const expr = `${norm.toFixed(2)}-(${delta})*(${maskExpr})`;
  return `${inputLabel}volume='${expr}':eval=frame${outputLabel}`;
}

export function buildFfmpegBurnInArgs(params: {
  inputName: string;
  outputName: string;
  assName: string;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  logoName?: string;
  dubbingName?: string;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  videoWidth: number;
  videoHeight: number;
  videoDurationMs?: number;
  fontsDir?: string;
}): string[] {
  const {
    inputName,
    outputName,
    assName,
    blurBox,
    videoEdit,
    overlay,
    logoName,
    dubbingName,
    dubbingConfig,
    duckedIntervals,
    videoWidth,
    videoHeight,
    videoDurationMs,
    fontsDir,
  } = params;

  const outDims = resolveOutputDimensions(
    videoWidth,
    videoHeight,
    videoEdit.aspectRatio,
  );
  const outW = outDims.width;
  const outH = outDims.height;

  const args: string[] = [];

  if (videoEdit.trimStartMs > 0) {
    args.push('-ss', (videoEdit.trimStartMs / 1000).toFixed(3));
  }
  if (videoEdit.trimEndMs !== null && videoEdit.trimEndMs > videoEdit.trimStartMs) {
    args.push('-to', (videoEdit.trimEndMs / 1000).toFixed(3));
  }

  args.push('-i', inputName);
  if (logoName) {
    args.push('-i', logoName);
  }
  const useDubbing = Boolean(dubbingName && dubbingConfig?.enabled);
  const dubInputIdx = logoName ? 2 : 1;
  if (useDubbing && dubbingName) {
    if (videoEdit.trimStartMs > 0) {
      args.push('-ss', (videoEdit.trimStartMs / 1000).toFixed(3));
    }
    if (videoEdit.trimEndMs !== null && videoEdit.trimEndMs > videoEdit.trimStartMs) {
      args.push('-to', (videoEdit.trimEndMs / 1000).toFixed(3));
    }
    args.push('-i', dubbingName);
  }

  const filterParts: string[] = [];
  let currentLabel = '0:v';

  // Step 0: Light Creator Video Polish (Flip, Zoom, Basic Color Filter)
  const preFilters: string[] = [];
  if (videoEdit.flipHorizontal) {
    preFilters.push('hflip');
  }
  const zoom = clamp(videoEdit.zoom ?? 1, 1, 1.35);
  if (zoom > 1.005) {
    const z = zoom.toFixed(3);
    preFilters.push(
      `crop=iw/${z}:ih/${z}:(iw-iw/${z})/2:(ih-ih/${z})/2`,
    );
  }
  const brightness = clamp(videoEdit.brightness ?? 1, 0.6, 1.5);
  const contrast = clamp(videoEdit.contrast ?? 1, 0.6, 1.6);
  const saturation = clamp(videoEdit.saturation ?? 1, 0, 2);
  if (
    Math.abs(brightness - 1) >= 0.005 ||
    Math.abs(contrast - 1) >= 0.005 ||
    Math.abs(saturation - 1) >= 0.005
  ) {
    const ffBright = clamp((brightness - 1) * 0.5, -0.4, 0.4).toFixed(3);
    preFilters.push(
      `eq=brightness=${ffBright}:contrast=${contrast.toFixed(2)}:saturation=${saturation.toFixed(2)}`,
    );
  }
  if (preFilters.length > 0) {
    filterParts.push(`[${currentLabel}]${preFilters.join(',')}[polished]`);
    currentLabel = 'polished';
  }

  // Step 1: Aspect Ratio framing (black pad OR CapCut-style blurred video background)
  if (videoEdit.aspectRatio !== 'original') {
    if (videoEdit.backgroundMode === 'blur') {
      filterParts.push(
        `[${currentLabel}]split=2[bg_src][fg_src]`,
        `[bg_src]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},boxblur=20:2,eq=brightness=-0.08[bg_blur]`,
        `[fg_src]scale=${outW}:${outH}:force_original_aspect_ratio=decrease[fg_fit]`,
        `[bg_blur][fg_fit]overlay=(W-w)/2:(H-h)/2[framed]`,
      );
    } else {
      filterParts.push(
        `[${currentLabel}]scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:black[framed]`,
      );
    }
    currentLabel = 'framed';
  }

  // Step 2: Cover Box (Gaussian Blur OR Solid Color Box)
  if (blurBox.enabled) {
    const bx = Math.max(0, Math.round(blurBox.x * outW));
    const by = Math.max(0, Math.round(blurBox.y * outH));
    const bw = makeEven(Math.min(outW - bx, blurBox.width * outW));
    const bh = makeEven(Math.min(outH - by, blurBox.height * outH));

    if (blurBox.mode === 'solid') {
      const colorExpr = hexToFfmpegColor(blurBox.solidColor, blurBox.solidOpacity);
      filterParts.push(
        `[${currentLabel}]drawbox=x=${bx}:y=${by}:w=${bw}:h=${bh}:color=${colorExpr}:t=fill[covered]`,
      );
      currentLabel = 'covered';
    } else {
      const radius = Math.max(2, Math.min(30, Math.round(blurBox.blurStrength / 2)));
      filterParts.push(
        `[${currentLabel}]split=2[base][tmp]`,
        `[tmp]crop=${bw}:${bh}:${bx}:${by},boxblur=${radius}:2[blurred]`,
        `[base][blurred]overlay=${bx}:${by}[covered]`,
      );
      currentLabel = 'covered';
    }
  }

  // Step 3: Optional Watermark Logo overlay
  if (logoName) {
    const logoW = makeEven(Math.max(24, Math.round(outW * overlay.logoScale)));
    const lx = Math.max(0, Math.round(overlay.logoX * outW - logoW / 2));
    const ly = Math.max(0, Math.round(overlay.logoY * outH - logoW / 2));
    const alpha = clamp(overlay.logoOpacity, 0.05, 1).toFixed(2);
    filterParts.push(
      `[1:v]scale=${logoW}:-1,format=rgba,colorchannelmixer=aa=${alpha}[logo]`,
      `[${currentLabel}][logo]overlay=${lx}:${ly}[withlogo]`,
    );
    currentLabel = 'withlogo';
  }

  // Step 4: Burn-in styled .ass subtitles (includes pinned title) + optional Fade-in/out
  const subtitlesFilter = fontsDir
    ? `subtitles=${assName}:fontsdir=${fontsDir}`
    : `subtitles=${assName}`;
  if (videoEdit.fadeInOut) {
    const startSec = Math.max(0, videoEdit.trimStartMs / 1000);
    const endSec =
      videoEdit.trimEndMs !== null && videoEdit.trimEndMs > videoEdit.trimStartMs
        ? videoEdit.trimEndMs / 1000
        : videoDurationMs && videoDurationMs > 0
          ? videoDurationMs / 1000
          : null;
    const clipSec = endSec !== null ? Math.max(0, endSec - startSec) : null;
    const fadeChain =
      clipSec !== null && clipSec > 1.1
        ? `${subtitlesFilter},fade=t=in:st=0:d=0.5,fade=t=out:st=${(clipSec - 0.5).toFixed(2)}:d=0.5`
        : `${subtitlesFilter},fade=t=in:st=0:d=0.5`;
    filterParts.push(`[${currentLabel}]${fadeChain}[vout]`);
  } else {
    filterParts.push(`[${currentLabel}]${subtitlesFilter}[vout]`);
  }

  // Step 5: Audio mixing (optional AI dubbing + ducking/mix/replace)
  if (useDubbing && dubbingConfig) {
    const dubVol = clamp(dubbingConfig.dubVolume, 0, 2).toFixed(2);
    const origVol = clamp(dubbingConfig.originalVolume, 0, 1).toFixed(2);
    const baseOrigVol = clamp(videoEdit.volume, 0, 2).toFixed(2);

    if (videoEdit.muted || dubbingConfig.audioMode === 'replace') {
      filterParts.push(`[${dubInputIdx}:a]volume=${dubVol}[aout]`);
    } else if (dubbingConfig.audioMode === 'ducking') {
      if (duckedIntervals && duckedIntervals.length > 0) {
        filterParts.push(
          buildFfmpegDuckingVolumeFilter({
            inputLabel: '[0:a]',
            outputLabel: '[ducked]',
            duckedIntervals,
            duckedVolume: dubbingConfig.originalVolume,
            normalVolume: videoEdit.volume,
            trimStartMs: videoEdit.trimStartMs,
          }),
          `[${dubInputIdx}:a]volume=${dubVol}[dub_mix]`,
          `[ducked][dub_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
        );
      } else {
        const ratio = clamp(
          Math.round(1 / Math.max(0.08, dubbingConfig.originalVolume)),
          2,
          14,
        );
        filterParts.push(
          `[0:a]volume=${baseOrigVol}[orig_a]`,
          `[${dubInputIdx}:a]volume=${dubVol},asplit=2[dub_sc][dub_mix]`,
          `[orig_a][dub_sc]sidechaincompress=threshold=0.012:ratio=${ratio}:attack=5:release=750:knee=4[ducked]`,
          `[ducked][dub_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
        );
      }
    } else {
      filterParts.push(
        `[0:a]volume=${origVol}[orig_a]`,
        `[${dubInputIdx}:a]volume=${dubVol}[dub_a]`,
        `[orig_a][dub_a]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
      );
    }

    args.push(
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
    );
  } else {
    args.push('-filter_complex', filterParts.join(';'), '-map', '[vout]');

    if (videoEdit.muted) {
      args.push('-an');
    } else {
      args.push('-map', '0:a?');
      if (Math.abs(videoEdit.volume - 1) > 0.01) {
        args.push('-af', `volume=${clamp(videoEdit.volume, 0, 2).toFixed(2)}`);
        args.push('-c:a', 'aac', '-b:a', '128k');
      } else {
        args.push('-c:a', 'copy');
      }
    }
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '20',
    '-movflags',
    '+faststart',
    outputName,
  );

  return args;
}

/**
 * Fast audio-only remux/mix args for Hybrid export (WebCodecs GPU video + original audio + optional AI dubbing).
 * Uses `-c:v copy` so video frames are untouched and merging takes ~0.5–1.5 seconds.
 */
export function buildFfmpegAudioMuxArgs(params: {
  videoOnlyName: string;
  originalInputName: string;
  outputName: string;
  videoEdit: VideoEditConfig;
  dubbingName?: string;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
}): string[] {
  const {
    videoOnlyName,
    originalInputName,
    outputName,
    videoEdit,
    dubbingName,
    dubbingConfig,
    duckedIntervals,
  } = params;

  const useDubbing = Boolean(dubbingName && dubbingConfig?.enabled);
  const args: string[] = ['-i', videoOnlyName];

  const trimArgs: string[] = [];
  if (videoEdit.trimStartMs > 0) {
    trimArgs.push('-ss', (videoEdit.trimStartMs / 1000).toFixed(3));
  }
  if (videoEdit.trimEndMs !== null && videoEdit.trimEndMs > videoEdit.trimStartMs) {
    trimArgs.push('-to', (videoEdit.trimEndMs / 1000).toFixed(3));
  }

  if (useDubbing && dubbingName && dubbingConfig) {
    const dubVol = clamp(dubbingConfig.dubVolume, 0, 2).toFixed(2);
    const origVol = clamp(dubbingConfig.originalVolume, 0, 1).toFixed(2);
    const baseOrigVol = clamp(videoEdit.volume, 0, 2).toFixed(2);

    if (videoEdit.muted || dubbingConfig.audioMode === 'replace') {
      args.push(...trimArgs, '-i', dubbingName);
      args.push(
        '-filter_complex',
        `[1:a]volume=${dubVol}[aout]`,
        '-map',
        '0:v:0',
        '-map',
        '[aout]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        outputName,
      );
      return args;
    }

    // Input 1 = original video (for audio), Input 2 = AI dubbing WAV
    args.push(...trimArgs, '-i', originalInputName);
    args.push(...trimArgs, '-i', dubbingName);

    const filterComplex =
      dubbingConfig.audioMode === 'ducking'
        ? duckedIntervals && duckedIntervals.length > 0
          ? [
              buildFfmpegDuckingVolumeFilter({
                inputLabel: '[1:a]',
                outputLabel: '[ducked]',
                duckedIntervals,
                duckedVolume: dubbingConfig.originalVolume,
                normalVolume: videoEdit.volume,
                trimStartMs: videoEdit.trimStartMs,
              }),
              `[2:a]volume=${dubVol}[dub_mix]`,
              `[ducked][dub_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
            ].join(';')
          : [
              `[1:a]volume=${baseOrigVol}[orig_a]`,
              `[2:a]volume=${dubVol},asplit=2[dub_sc][dub_mix]`,
              `[orig_a][dub_sc]sidechaincompress=threshold=0.012:ratio=${clamp(Math.round(1 / Math.max(0.08, dubbingConfig.originalVolume)), 2, 14)}:attack=5:release=750:knee=4[ducked]`,
              `[ducked][dub_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
            ].join(';')
        : [
            `[1:a]volume=${origVol}[orig_a]`,
            `[2:a]volume=${dubVol}[dub_a]`,
            `[orig_a][dub_a]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`,
          ].join(';');

    args.push(
      '-filter_complex',
      filterComplex,
      '-map',
      '0:v:0',
      '-map',
      '[aout]',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      '-movflags',
      '+faststart',
      outputName,
    );
    return args;
  }

  args.push(...trimArgs, '-i', originalInputName);
  args.push('-map', '0:v:0', '-map', '1:a?', '-c:v', 'copy');

  if (Math.abs(videoEdit.volume - 1) > 0.01) {
    args.push(
      '-af',
      `volume=${clamp(videoEdit.volume, 0, 2).toFixed(2)}`,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
    );
  } else {
    args.push('-c:a', 'copy');
  }

  args.push('-shortest', '-movflags', '+faststart', outputName);
  return args;
}
