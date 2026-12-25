'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Image as ImageIcon, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  hexToRgba,
  type AspectRatioPreset,
  type BlurBoxConfig,
} from '@/lib/subtitle-style';

type ThumbnailStyleId = 'viral_yellow' | 'review_gradient' | 'shorts_box';
type ThumbnailAspect = '16:9' | '9:16' | '1:1';
type ThumbnailTextPos = 'top' | 'middle' | 'bottom';

interface ThumbnailCreatorTabProps {
  videoFile: File | null;
  logoFile: File | null;
  blurBox: BlurBoxConfig;
  defaultAspectRatio: AspectRatioPreset;
  videoWidth: number;
  videoHeight: number;
  suggestedTitle: string;
  projectTitle: string;
  onClose: () => void;
}

const THUMB_DIMS: Record<ThumbnailAspect, { width: number; height: number; label: string }> = {
  '16:9': { width: 1280, height: 720, label: 'YouTube (16:9)' },
  '9:16': { width: 1080, height: 1920, label: 'Shorts (9:16)' },
  '1:1': { width: 1080, height: 1080, label: 'Vuông (1:1)' },
};

const THUMB_STYLES: Array<{ id: ThumbnailStyleId; label: string }> = [
  { id: 'viral_yellow', label: 'Vàng nổi bật' },
  { id: 'review_gradient', label: 'Gradient Review' },
  { id: 'shorts_box', label: 'Hộp chữ Shorts' },
];

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  maxLines: number = 4,
): string[] {
  const paragraphs = rawText.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0]!;
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i]!;
      }
    }
    lines.push(current);
  }

  return lines.slice(0, maxLines);
}

export function ThumbnailCreatorTab({
  videoFile,
  logoFile,
  blurBox,
  defaultAspectRatio,
  videoWidth,
  videoHeight,
  suggestedTitle,
  projectTitle,
  onClose,
}: ThumbnailCreatorTabProps) {
  const initialAspect: ThumbnailAspect =
    defaultAspectRatio === '9:16'
      ? '9:16'
      : defaultAspectRatio === '1:1'
        ? '1:1'
        : defaultAspectRatio === '16:9'
          ? '16:9'
          : videoHeight > videoWidth
            ? '9:16'
            : '16:9';

  const [aspect, setAspect] = useState<ThumbnailAspect>(initialAspect);
  const [thumbStyle, setThumbStyle] = useState<ThumbnailStyleId>('viral_yellow');
  const [textPos, setTextPos] = useState<ThumbnailTextPos>('bottom');
  const [coverText, setCoverText] = useState<string>(
    suggestedTitle.trim() || projectTitle.trim(),
  );
  const [applyCoverBox, setApplyCoverBox] = useState<boolean>(blurBox.enabled);
  const [durationSec, setDurationSec] = useState(0);
  const [frameTimeSec, setFrameTimeSec] = useState(0);
  const [videoReady, setVideoReady] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const [logoLoadedTick, setLogoLoadedTick] = useState(0);

  // Update suggested title if user hasn't typed anything yet
  useEffect(() => {
    if (!coverText.trim() && suggestedTitle.trim()) {
      const timer = window.setTimeout(() => setCoverText(suggestedTitle.trim()), 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [suggestedTitle, coverText]);

  // Load local video into offscreen <video>
  useEffect(() => {
    if (!videoFile) return;
    const url = URL.createObjectURL(videoFile);
    const v = videoRef.current;
    if (v) {
      v.src = url;
      v.load();
    }
    return () => {
      if (v) {
        v.removeAttribute('src');
        v.load();
      }
      URL.revokeObjectURL(url);
    };
  }, [videoFile]);

  // Load optional logo watermark
  useEffect(() => {
    if (!logoFile) {
      logoImgRef.current = null;
      return;
    }
    const url = URL.createObjectURL(logoFile);
    const img = new Image();
    img.onload = () => {
      logoImgRef.current = img;
      setLogoLoadedTick((t) => t + 1);
    };
    img.src = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [logoFile]);

  const dims = THUMB_DIMS[aspect];

  // Draw current frame + cover box + styled cover headline on Canvas
  const renderThumbnail = () => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = dims.width;
    const H = dims.height;
    canvas.width = W;
    canvas.height = H;

    // Background fill
    ctx.fillStyle = '#0C0E12';
    ctx.fillRect(0, 0, W, H);

    // Draw video frame (cover-crop so thumbnail has zero black bars)
    if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      const srcW = video.videoWidth;
      const srcH = video.videoHeight;
      const scale = Math.max(W / srcW, H / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const offsetX = (W - drawW) / 2;
      const offsetY = (H - drawH) / 2;
      ctx.drawImage(video, offsetX, offsetY, drawW, drawH);

      // Optional Cover Box to hide Chinese hardsubs on the thumbnail
      if (applyCoverBox && blurBox.enabled) {
        const bx = blurBox.x * W;
        const by = blurBox.y * H;
        const bw = blurBox.width * W;
        const bh = blurBox.height * H;
        ctx.save();
        if (blurBox.mode === 'solid') {
          ctx.fillStyle = hexToRgba(blurBox.solidColor, blurBox.solidOpacity);
          ctx.fillRect(bx, by, bw, bh);
        } else {
          ctx.beginPath();
          ctx.rect(bx, by, bw, bh);
          ctx.clip();
          ctx.filter = `blur(${Math.max(10, blurBox.blurStrength)}px)`;
          ctx.drawImage(video, offsetX, offsetY, drawW, drawH);
          ctx.filter = 'none';
          ctx.fillStyle = 'rgba(12, 14, 18, 0.28)';
          ctx.fillRect(bx, by, bw, bh);
        }
        ctx.restore();
      }
    }

    // Subtle dark vignette for legibility
    if (thumbStyle === 'review_gradient') {
      const grad =
        textPos === 'top'
          ? ctx.createLinearGradient(0, 0, 0, H * 0.55)
          : ctx.createLinearGradient(0, H * 0.42, 0, H);
      if (textPos === 'top') {
        grad.addColorStop(0, 'rgba(10, 12, 16, 0.92)');
        grad.addColorStop(0.65, 'rgba(10, 12, 16, 0.45)');
        grad.addColorStop(1, 'rgba(10, 12, 16, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H * 0.55);
      } else {
        grad.addColorStop(0, 'rgba(10, 12, 16, 0)');
        grad.addColorStop(0.45, 'rgba(10, 12, 16, 0.58)');
        grad.addColorStop(1, 'rgba(10, 12, 16, 0.94)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, H * 0.42, W, H * 0.58);
      }
    } else if (thumbStyle === 'viral_yellow') {
      const grad = ctx.createLinearGradient(0, H * 0.55, 0, H);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.65)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, H * 0.55, W, H * 0.45);
    }

    // Optional Logo Watermark (top-right corner)
    const logoImg = logoImgRef.current;
    if (logoImg && logoImg.naturalWidth > 0) {
      const targetLogoW = Math.round(W * 0.14);
      const targetLogoH = Math.round(
        (targetLogoW * logoImg.naturalHeight) / logoImg.naturalWidth,
      );
      const margin = Math.round(W * 0.04);
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.drawImage(logoImg, W - targetLogoW - margin, margin, targetLogoW, targetLogoH);
      ctx.restore();
    }

    // Draw Cover Headline Text
    const text = coverText.trim();
    if (!text) return;

    const isVertical = H > W;
    const fontSize = Math.round(isVertical ? W * 0.088 : H * 0.108);
    const lineHeight = Math.round(fontSize * 1.24);
    const maxTextWidth = W * 0.86;

    ctx.save();
    ctx.font = `800 ${fontSize}px "Be Vietnam Pro", "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = wrapCanvasText(ctx, text.toUpperCase(), maxTextWidth, 4);
    const totalHeight = lines.length * lineHeight;

    let startY: number;
    if (textPos === 'top') {
      startY = H * 0.14 + lineHeight / 2;
    } else if (textPos === 'middle') {
      startY = (H - totalHeight) / 2 + lineHeight / 2;
    } else {
      startY = H * (isVertical ? 0.8 : 0.84) - totalHeight + lineHeight / 2;
    }

    if (thumbStyle === 'review_gradient') {
      // Lime accent bar above title
      const barW = Math.round(W * 0.12);
      const barH = Math.max(6, Math.round(fontSize * 0.12));
      ctx.fillStyle = '#A3E635';
      ctx.beginPath();
      ctx.roundRect(W / 2 - barW / 2, startY - lineHeight * 0.78, barW, barH, barH / 2);
      ctx.fill();
    }

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      if (thumbStyle === 'shorts_box') {
        const metrics = ctx.measureText(line);
        const padX = Math.round(fontSize * 0.36);
        const padY = Math.round(fontSize * 0.18);
        const boxW = metrics.width + padX * 2;
        const boxH = fontSize + padY * 2;
        ctx.fillStyle = idx === 0 ? '#A3E635' : 'rgba(12, 14, 18, 0.9)';
        ctx.beginPath();
        ctx.roundRect(W / 2 - boxW / 2, y - boxH / 2, boxW, boxH, Math.round(fontSize * 0.22));
        ctx.fill();
        ctx.fillStyle = idx === 0 ? '#121F00' : '#FFFFFF';
        ctx.fillText(line, W / 2, y + 2);
      } else if (thumbStyle === 'review_gradient') {
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 4;
        ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.08));
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.lineJoin = 'round';
        ctx.strokeText(line, W / 2, y);
        ctx.fillStyle = idx === 0 ? '#FFFFFF' : '#D4FF93';
        ctx.fillText(line, W / 2, y);
      } else {
        // viral_yellow
        ctx.shadowColor = 'rgba(0,0,0,0.92)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 6;
        ctx.lineWidth = Math.max(8, Math.round(fontSize * 0.16));
        ctx.strokeStyle = '#09090B';
        ctx.lineJoin = 'round';
        ctx.strokeText(line, W / 2, y);
        ctx.fillStyle = idx === lines.length - 1 && lines.length > 1 ? '#FFFFFF' : '#FACC15';
        ctx.fillText(line, W / 2, y);
      }
    });

    ctx.restore();
  };

  useEffect(() => {
    renderThumbnail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    aspect,
    thumbStyle,
    textPos,
    coverText,
    applyCoverBox,
    videoReady,
    frameTimeSec,
    logoLoadedTick,
  ]);

  const handleScrubFrame = (sec: number) => {
    setFrameTimeSec(sec);
    const v = videoRef.current;
    if (v && Number.isFinite(v.duration)) {
      v.currentTime = Math.min(Math.max(0, sec), v.duration);
    }
  };

  const handleDownloadThumbnail = () => {
    renderThumbnail();
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeBase =
          projectTitle.replace(/[^\w\-. ]+/g, '_').trim() || 'thumbnail';
        a.href = url;
        a.download = `${safeBase}-cover-${aspect.replace(':', 'x')}.jpg`;
        a.click();
        URL.revokeObjectURL(url);
      },
      'image/jpeg',
      0.92,
    );
  };

  return (
    <>
      {/* Hidden offscreen video for instant local frame capture */}
      <video
        ref={videoRef}
        muted
        playsInline
        preload="auto"
        className="hidden"
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration || 0;
          setDurationSec(dur);
          const initial = dur > 1 ? Math.min(dur * 0.15, dur - 0.1) : 0;
          setFrameTimeSec(initial);
          e.currentTarget.currentTime = initial;
        }}
        onSeeked={() => {
          setVideoReady(true);
          renderThumbnail();
        }}
        onLoadedData={() => {
          setVideoReady(true);
          renderThumbnail();
        }}
      />

      <div className="flex-1 min-h-0 overflow-y-auto timeline-scrollbar px-5 py-3.5 space-y-3 text-xs">
        {!videoFile ? (
          <div className="rounded-xl border border-dashed border-outline-variant p-6 text-center space-y-1.5 text-on-surface-variant">
            <ImageIcon className="h-5 w-5 mx-auto text-primary" />
            <p className="font-semibold text-on-surface">Chưa có video cục bộ</p>
            <p className="text-[11px]">
              Hãy chọn file video MP4 trong Studio để chụp khung hình làm ảnh bìa.
            </p>
          </div>
        ) : (
          <>
            {/* Live Canvas Preview */}
            <div className="rounded-xl border border-outline-variant bg-surface-lowest p-2 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className="max-h-[230px] max-w-full w-auto h-auto rounded-lg bg-black shadow"
              />
            </div>

            {/* Frame Scrubber */}
            <div className="rounded-xl bg-surface-container/70 px-3 py-2 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-on-surface">
                  Chọn khung hình từ video
                </span>
                <span className="font-mono text-primary tabular-nums">
                  {frameTimeSec.toFixed(1)}s / {durationSec.toFixed(1)}s
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, durationSec)}
                step={0.1}
                value={Math.min(frameTimeSec, Math.max(0.1, durationSec))}
                onChange={(e) => handleScrubFrame(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            {/* Headline text input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-on-surface">
                  Chữ tiêu đề trên ảnh bìa
                </span>
                {suggestedTitle.trim() && coverText.trim() !== suggestedTitle.trim() ? (
                  <button
                    type="button"
                    onClick={() => setCoverText(suggestedTitle.trim())}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    Lấy từ SEO YouTube
                  </button>
                ) : null}
              </div>
              <textarea
                rows={2}
                placeholder="Nhập tiêu đề ngắn nổi bật (1–2 dòng)..."
                value={coverText}
                onChange={(e) => setCoverText(e.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-surface-lowest px-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary resize-none"
              />
            </div>

            {/* Aspect, Style & Position Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <span className="block text-on-surface-variant">Kích thước ảnh bìa</span>
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-full bg-surface-container">
                  {(Object.keys(THUMB_DIMS) as ThumbnailAspect[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAspect(key)}
                      className={`py-1 rounded-full text-[10px] font-semibold cursor-pointer ${
                        aspect === key
                          ? 'bg-primary text-primary-foreground'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-on-surface-variant">Vị trí chữ</span>
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-full bg-surface-container">
                  {(
                    [
                      ['top', 'Trên'],
                      ['middle', 'Giữa'],
                      ['bottom', 'Dưới'],
                    ] as Array<[ThumbnailTextPos, string]>
                  ).map(([pos, label]) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setTextPos(pos)}
                      className={`py-1 rounded-full text-[10px] font-semibold cursor-pointer ${
                        textPos === pos
                          ? 'bg-primary text-primary-foreground'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {THUMB_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setThumbStyle(st.id)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      thumbStyle === st.id
                        ? 'bg-primary-container text-on-primary-container border border-primary/50'
                        : 'bg-surface-high text-on-surface-variant hover:text-on-surface border border-transparent'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {blurBox.enabled ? (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-on-surface-variant cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyCoverBox}
                    onChange={(e) => setApplyCoverBox(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-primary"
                  />
                  Che sub gốc
                </label>
              ) : null}
            </div>
          </>
        )}
      </div>

      <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-outline-variant/60 bg-muted/40 px-5 py-3 gap-2 flex-wrap sm:flex-nowrap">
        <Button type="button" variant="outline" onClick={onClose}>
          Đóng
        </Button>
        <Button
          type="button"
          disabled={!videoFile}
          onClick={handleDownloadThumbnail}
        >
          <Download className="size-3.5" />
          Tải ảnh bìa ({dims.width}×{dims.height})
        </Button>
      </DialogFooter>
    </>
  );
}
