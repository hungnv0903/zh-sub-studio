import type { SubtitleCue } from './types';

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
}

export interface BlurBoxConfig {
  enabled: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  blurStrength: number;
}

export interface SubtitleStylePreset {
  id: string;
  label: string;
  badge: string;
  style: SubtitleStyle;
}

export const DEFAULT_BLUR_BOX: BlurBoxConfig = {
  enabled: false,
  x: 0.1,
  y: 0.8,
  width: 0.8,
  height: 0.12,
  blurStrength: 16,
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
      positionY: 0.85,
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

export function drawSubtitleOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  canvasWidth: number,
  canvasHeight: number,
  style: SubtitleStyle,
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (!text.trim() || canvasWidth <= 0 || canvasHeight <= 0) {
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

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const maxWidth = lines.reduce(
    (max, line) => Math.max(max, ctx.measureText(line).width),
    0,
  );
  const totalHeight = lines.length * lineHeight;
  const centerX = canvasWidth * clamp(style.positionX, 0.05, 0.95);
  const centerY = canvasHeight * clamp(style.positionY, 0.05, 0.95);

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

  lines.forEach((line, idx) => {
    const y = firstLineY + idx * lineHeight;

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
      ctx.strokeText(line, centerX, y);
    }

    ctx.fillStyle = style.color;
    ctx.fillText(line, centerX, y);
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
  title: string = 'ZH-VN Subtitle Studio',
): string {
  const safeW = Math.max(320, Math.round(videoWidth));
  const safeH = Math.max(240, Math.round(videoHeight));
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

  const header = [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    `PlayResX: ${safeW}`,
    `PlayResY: ${safeH}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${style.fontFamily},${fontSize},${primaryColour},&H000000FF,${outlineColour},${backColour},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},5,20,20,20,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const dialogues = cues.map((cue) => {
    const start = msToAssTimestamp(cue.startMs);
    const end = msToAssTimestamp(cue.endMs);
    const raw = cue.vi !== undefined && cue.vi.trim().length > 0 ? cue.vi : cue.zh;
    const escaped = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\\N');
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,{\\an5\\pos(${posX},${posY})}${escaped}`;
  });

  return [...header, ...dialogues].join('\n') + '\n';
}

function makeEven(n: number): number {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

export function buildFfmpegBurnInArgs(params: {
  inputName: string;
  outputName: string;
  assName: string;
  blurBox: BlurBoxConfig;
  videoWidth: number;
  videoHeight: number;
  fontsDir?: string;
}): string[] {
  const { inputName, outputName, assName, blurBox, videoWidth, videoHeight, fontsDir } =
    params;

  const subtitlesFilter = fontsDir
    ? `subtitles=${assName}:fontsdir=${fontsDir}`
    : `subtitles=${assName}`;

  if (!blurBox.enabled) {
    return [
      '-i',
      inputName,
      '-vf',
      subtitlesFilter,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-c:a',
      'copy',
      '-movflags',
      '+faststart',
      outputName,
    ];
  }

  const bx = Math.max(0, Math.round(blurBox.x * videoWidth));
  const by = Math.max(0, Math.round(blurBox.y * videoHeight));
  const bw = makeEven(Math.min(videoWidth - bx, blurBox.width * videoWidth));
  const bh = makeEven(Math.min(videoHeight - by, blurBox.height * videoHeight));
  const radius = Math.max(2, Math.min(30, Math.round(blurBox.blurStrength / 2)));

  const filterComplex = [
    `[0:v]split=2[base][tmp]`,
    `[tmp]crop=${bw}:${bh}:${bx}:${by},boxblur=${radius}:2[blurred]`,
    `[base][blurred]overlay=${bx}:${by}[withblur]`,
    `[withblur]${subtitlesFilter}[vout]`,
  ].join(';');

  return [
    '-i',
    inputName,
    '-filter_complex',
    filterComplex,
    '-map',
    '[vout]',
    '-map',
    '0:a?',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '22',
    '-c:a',
    'copy',
    '-movflags',
    '+faststart',
    outputName,
  ];
}
