'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film, Move, Pause, Play, ScanText, Video, Volume2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useEditorStyleStore } from '@/lib/editor-store';
import {
  drawSubtitleOnCanvas,
  generateStyledAss,
  hexToRgba,
  resolveOutputDimensions,
} from '@/lib/subtitle-style';
import {
  findActiveCue,
  mergeCueWithNext,
  msToSrtTime,
  splitCueAtTime,
  updateCueTiming,
} from '@/lib/subtitle-time';
import type { SubtitleCue } from '@/lib/types';
import { DubbingDialog } from './dubbing-dialog';
import { HardsubOcrDialog } from './hardsub-ocr-dialog';
import { StylePanel } from './style-panel';
import { VideoBurnInDialog } from './video-burn-in-dialog';
import { WaveformTimeline } from './waveform-timeline';

interface VideoStudioProps {
  projectTitle: string;
  cues: SubtitleCue[];
  externalVideoFile?: File | null;
  geminiApiKey?: string;
  onSelectLocalVideo?: (file: File) => void;
  onReplaceCues: (
    nextCues: SubtitleCue[],
    changedCueIds?: number[],
    forceFullReplace?: boolean,
  ) => void;
}

type DragMode = 'subtitle' | 'blur-move' | 'blur-resize' | 'logo-move' | null;

const ASPECT_CLASS: Record<string, string> = {
  original: 'aspect-video w-full',
  '16:9': 'aspect-video w-full',
  '9:16': 'aspect-[9/16] max-h-[65vh] mx-auto',
  '1:1': 'aspect-square max-h-[62vh] mx-auto',
};

export function VideoStudio({
  projectTitle,
  cues,
  externalVideoFile,
  geminiApiKey,
  onSelectLocalVideo,
  onReplaceCues,
}: VideoStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [localVideoFile, setLocalVideoFile] = useState<File | null>(
    externalVideoFile ?? null,
  );
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [videoMeta, setVideoMeta] = useState({
    width: 1280,
    height: 720,
    durationMs: 0,
  });
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedCueId, setSelectedCueId] = useState<number | null>(
    cues[0]?.id ?? null,
  );
  const [burnOpen, setBurnOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [dubbingOpen, setDubbingOpen] = useState(false);

  const activeVideoFile = externalVideoFile ?? localVideoFile;

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeVideoFile) {
      return;
    }
    const nextUrl = URL.createObjectURL(activeVideoFile);
    const timer = window.setTimeout(() => {
      setVideoUrl(nextUrl);
      setPlaybackError(null);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(nextUrl);
    };
  }, [activeVideoFile]);

  useEffect(() => {
    if (!logoFile) {
      return;
    }
    const nextUrl = URL.createObjectURL(logoFile);
    const timer = window.setTimeout(() => {
      setLogoUrl(nextUrl);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(nextUrl);
    };
  }, [logoFile]);

  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    initialX: number;
    initialY: number;
    initialW: number;
    initialH: number;
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    initialX: 0,
    initialY: 0,
    initialW: 0,
    initialH: 0,
  });

  const style = useEditorStyleStore((s) => s.style);
  const blurBox = useEditorStyleStore((s) => s.blurBox);
  const videoEdit = useEditorStyleStore((s) => s.videoEdit);
  const overlay = useEditorStyleStore((s) => s.overlay);
  const updateStyle = useEditorStyleStore((s) => s.updateStyle);
  const updateBlurBox = useEditorStyleStore((s) => s.updateBlurBox);
  const updateOverlay = useEditorStyleStore((s) => s.updateOverlay);

  const outputDims = useMemo(
    () =>
      resolveOutputDimensions(
        videoMeta.width,
        videoMeta.height,
        videoEdit.aspectRatio,
      ),
    [videoMeta.width, videoMeta.height, videoEdit.aspectRatio],
  );

  // Sync volume & mute directly onto the HTML5 <video> element
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = videoEdit.muted;
    el.volume = Math.min(1, Math.max(0, videoEdit.volume));
  }, [videoEdit.muted, videoEdit.volume, videoElement]);

  const activeCue = useMemo(
    () => findActiveCue(cues, currentTimeMs),
    [cues, currentTimeMs],
  );

  const previewText = useMemo(() => {
    if (activeCue) {
      return activeCue.vi?.trim() || activeCue.zh;
    }
    if (!videoUrl && cues[0]) {
      return cues[0].vi?.trim() || cues[0].zh;
    }
    return '';
  }, [activeCue, cues, videoUrl]);

  const activeCueProgress = useMemo(() => {
    if (!activeCue) return 0.5;
    const duration = activeCue.endMs - activeCue.startMs;
    if (duration <= 0) return 0.5;
    return Math.min(1, Math.max(0, (currentTimeMs - activeCue.startMs) / duration));
  }, [activeCue, currentTimeMs]);

  // Draw live WYSIWYG subtitle & pinned title on Canvas using shared normalized style schema
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawSubtitleOnCanvas(
      ctx,
      previewText,
      canvas.width,
      canvas.height,
      style,
      overlay,
      activeCueProgress,
    );
  }, [previewText, style, overlay, activeCueProgress, outputDims.width, outputDims.height]);

  // Global keyboard shortcuts: Ctrl+Z / Ctrl+Y / Space
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (isEditing) return;
        e.preventDefault();
        if (e.shiftKey) {
          useEditorStyleStore.temporal.getState().redo();
        } else {
          useEditorStyleStore.temporal.getState().undo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (isEditing) return;
        e.preventDefault();
        useEditorStyleStore.temporal.getState().redo();
        return;
      }

      if (e.code === 'Space' && !isEditing && videoRef.current) {
        e.preventDefault();
        if (videoRef.current.paused) {
          void videoRef.current.play().catch((err: unknown) => {
            setPlaybackError(
              err instanceof Error
                ? `Không phát được video: ${err.message}`
                : 'Không phát được video cục bộ.',
            );
          });
        } else {
          videoRef.current.pause();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Pointer drag/resize handler for subtitle position, cover box, and logo
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      const drag = dragStateRef.current;
      if (!stage || !drag.mode) return;

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = (e.clientX - drag.startX) / rect.width;
      const dy = (e.clientY - drag.startY) / rect.height;

      if (drag.mode === 'subtitle') {
        const rawX = Math.min(0.95, Math.max(0.05, drag.initialX + dx));
        const snappedX = Math.abs(rawX - 0.5) < 0.025 ? 0.5 : rawX;
        const nextY = Math.min(0.94, Math.max(0.08, drag.initialY + dy));
        updateStyle({ positionX: snappedX, positionY: nextY });
      } else if (drag.mode === 'blur-move') {
        const nextX = Math.min(1 - drag.initialW, Math.max(0, drag.initialX + dx));
        const nextY = Math.min(1 - drag.initialH, Math.max(0, drag.initialY + dy));
        updateBlurBox({ x: nextX, y: nextY });
      } else if (drag.mode === 'blur-resize') {
        const nextW = Math.min(1 - drag.initialX, Math.max(0.08, drag.initialW + dx));
        const nextH = Math.min(1 - drag.initialY, Math.max(0.04, drag.initialH + dy));
        updateBlurBox({ width: nextW, height: nextH });
      } else if (drag.mode === 'logo-move') {
        const nextX = Math.min(0.95, Math.max(0.05, drag.initialX + dx));
        const nextY = Math.min(0.95, Math.max(0.05, drag.initialY + dy));
        updateOverlay({ logoX: nextX, logoY: nextY });
      }
    };

    const handlePointerUp = () => {
      dragStateRef.current.mode = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [updateStyle, updateBlurBox, updateOverlay]);

  const handleSelectVideoFile = (file: File | null) => {
    if (!file) return;
    setLocalVideoFile(file);
    onSelectLocalVideo?.(file);
    setCurrentTimeMs(0);
    setPlaying(false);
    setPlaybackError(null);
  };

  const handleTogglePlay = async () => {
    const el = videoRef.current;
    if (!el || !videoUrl) return;
    setPlaybackError(null);
    try {
      if (el.paused) {
        if (videoEdit.trimStartMs > 0 && currentTimeMs < videoEdit.trimStartMs) {
          el.currentTime = videoEdit.trimStartMs / 1000;
        }
        await el.play();
      } else {
        el.pause();
      }
    } catch (err: unknown) {
      setPlaybackError(
        err instanceof Error
          ? `Không phát được video: ${err.message}`
          : 'Không phát được video cục bộ.',
      );
    }
  };

  const handleSeekMs = (ms: number) => {
    const el = videoRef.current;
    setCurrentTimeMs(ms);
    if (el && Number.isFinite(el.duration)) {
      el.currentTime = Math.min(el.duration, Math.max(0, ms / 1000));
    }
  };

  const handleExportStyledAss = () => {
    const content = generateStyledAss(
      cues,
      style,
      outputDims.width,
      outputDims.height,
      projectTitle,
      {
        trimStartMs: videoEdit.trimStartMs,
        trimEndMs: videoEdit.trimEndMs,
        overlay,
      },
    );
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectTitle.replace(/[^\w\-. ]+/g, '_').trim() || 'subtitle'}-styled.ass`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-3 min-w-0">
        {/* Local Video Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => handleSelectVideoFile(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Video className="size-3.5" />
              {activeVideoFile ? 'Đổi video cục bộ' : 'Chọn video cục bộ'}
            </Button>
            {activeVideoFile ? (
              <Badge variant="secondary" className="max-w-60 truncate text-[11px]">
                {activeVideoFile.name} · {outputDims.width}×{outputDims.height}
              </Badge>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                Phát qua URL.createObjectURL (không upload video lên server)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOcrOpen(true)}
              disabled={!activeVideoFile}
            >
              <ScanText className="size-3.5" />
              Hardsub OCR
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDubbingOpen(true)}
              disabled={cues.length === 0}
            >
              <Volume2 className="size-3.5" />
              Lồng tiếng AI
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportStyledAss}
              disabled={cues.length === 0}
            >
              <Download className="size-3.5" />
              Xuất .ASS theo Style
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setBurnOpen(true)}
              disabled={!activeVideoFile || cues.length === 0}
            >
              <Film className="size-3.5" />
              Burn-in MP4
            </Button>
          </div>
        </div>

        {/* WYSIWYG Video + Cover Box + Logo + Canvas Stage */}
        <div className="overflow-hidden rounded-xl border bg-zinc-950">
          <div className="flex w-full items-center justify-center bg-zinc-950 p-2">
            <div
              ref={stageRef}
              className={`relative flex select-none items-center justify-center overflow-hidden bg-black ${ASPECT_CLASS[videoEdit.aspectRatio] ?? 'aspect-video w-full'}`}
            >
              {activeVideoFile && videoUrl ? (
                <video
                  ref={(el) => {
                    videoRef.current = el;
                    setVideoElement(el);
                  }}
                  src={videoUrl}
                  className="h-full w-full object-contain"
                  playsInline
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    setVideoMeta({
                      width: el.videoWidth || 1280,
                      height: el.videoHeight || 720,
                      durationMs: Math.round((el.duration || 0) * 1000),
                    });
                  }}
                  onTimeUpdate={(e) => {
                    const ms = Math.round(e.currentTarget.currentTime * 1000);
                    setCurrentTimeMs(ms);
                    if (
                      videoEdit.trimEndMs !== null &&
                      ms >= videoEdit.trimEndMs &&
                      !e.currentTarget.paused
                    ) {
                      e.currentTarget.pause();
                    }
                  }}
                  onPlay={() => {
                    setPlaying(true);
                    setPlaybackError(null);
                  }}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  onError={() => {
                    setPlaying(false);
                    setPlaybackError(
                      'Trình duyệt không đọc được nguồn video. Hãy thử chọn lại file video MP4 (H.264/AAC).',
                    );
                  }}
                />
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 text-center text-zinc-400">
                  <Video className="size-10 opacity-60" />
                  <p className="text-sm font-medium text-zinc-200">
                    Xem trước phụ đề WYSIWYG
                  </p>
                  <p className="max-w-sm text-xs">
                    Chọn video MP4 từ máy để căn khung che sub Trung (mặc định 20% đáy), đổi tỷ lệ 9:16/16:9/1:1, chỉnh âm lượng và chèn Logo.
                  </p>
                </div>
              )}

              {/* Default Bottom 20% Cover Box (Blur or Solid) */}
              {blurBox.enabled ? (
                <div
                  style={{
                    left: `${blurBox.x * 100}%`,
                    top: `${blurBox.y * 100}%`,
                    width: `${blurBox.width * 100}%`,
                    height: `${blurBox.height * 100}%`,
                    ...(blurBox.mode === 'solid'
                      ? {
                          backgroundColor: hexToRgba(
                            blurBox.solidColor,
                            blurBox.solidOpacity,
                          ),
                        }
                      : {
                          backdropFilter: `blur(${blurBox.blurStrength}px)`,
                          WebkitBackdropFilter: `blur(${blurBox.blurStrength}px)`,
                          backgroundColor: 'rgba(255,255,255,0.08)',
                        }),
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      mode: 'blur-move',
                      startX: e.clientX,
                      startY: e.clientY,
                      initialX: blurBox.x,
                      initialY: blurBox.y,
                      initialW: blurBox.width,
                      initialH: blurBox.height,
                    };
                  }}
                  className="absolute z-10 cursor-move rounded border border-dashed border-sky-400/90"
                >
                  <span className="pointer-events-none absolute top-1 left-1 rounded bg-sky-500/80 px-1 py-0.5 text-[9px] font-medium text-white">
                    {blurBox.mode === 'solid' ? 'Solid Cover' : 'Blur Box'}
                  </span>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragStateRef.current = {
                        mode: 'blur-resize',
                        startX: e.clientX,
                        startY: e.clientY,
                        initialX: blurBox.x,
                        initialY: blurBox.y,
                        initialW: blurBox.width,
                        initialH: blurBox.height,
                      };
                    }}
                    className="absolute right-0 bottom-0 size-4 cursor-nwse-resize rounded-tl bg-sky-400/90"
                    title="Kéo để thay đổi kích thước"
                  />
                </div>
              ) : null}

              {/* Draggable Logo Watermark */}
              {logoFile && logoUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={logoUrl}
                  alt="Logo watermark"
                  draggable={false}
                  style={{
                    left: `${overlay.logoX * 100}%`,
                    top: `${overlay.logoY * 100}%`,
                    width: `${overlay.logoScale * 100}%`,
                    opacity: overlay.logoOpacity,
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      mode: 'logo-move',
                      startX: e.clientX,
                      startY: e.clientY,
                      initialX: overlay.logoX,
                      initialY: overlay.logoY,
                      initialW: 0,
                      initialH: 0,
                    };
                  }}
                  className="absolute z-15 -translate-x-1/2 -translate-y-1/2 cursor-move select-none"
                />
              ) : null}

              {/* Live Canvas 2D Subtitle + Title Renderer */}
              <canvas
                ref={canvasRef}
                width={outputDims.width}
                height={outputDims.height}
                className="pointer-events-none absolute inset-0 z-20 h-full w-full object-contain"
              />

              {/* Draggable Subtitle Position Handle */}
              <button
                type="button"
                style={{
                  left: `${style.positionX * 100}%`,
                  top: `${style.positionY * 100}%`,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragStateRef.current = {
                    mode: 'subtitle',
                    startX: e.clientX,
                    startY: e.clientY,
                    initialX: style.positionX,
                    initialY: style.positionY,
                    initialW: 0,
                    initialH: 0,
                  };
                }}
                className="absolute z-30 flex -translate-x-1/2 -translate-y-1/2 cursor-grab items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white/80 opacity-0 ring-1 ring-white/40 transition-opacity hover:opacity-100 active:cursor-grabbing"
                title="Kéo để di chuyển vị trí phụ đề"
              >
                <Move className="size-2.5" />
                Kéo vị trí
              </button>
            </div>
          </div>

          {/* Transport Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 gap-1 px-2.5"
                disabled={!videoUrl}
                onClick={() => void handleTogglePlay()}
              >
                {playing ? (
                  <>
                    <Pause className="size-3.5" /> Tạm dừng
                  </>
                ) : (
                  <>
                    <Play className="size-3.5" /> Phát
                  </>
                )}
              </Button>
              <span className="font-mono text-[11px] text-zinc-400">
                {msToSrtTime(currentTimeMs)} / {msToSrtTime(videoMeta.durationMs)}
              </span>
            </div>

            <div className="max-w-md truncate text-[11px] text-zinc-400">
              {playbackError ? (
                <span className="text-red-400">{playbackError}</span>
              ) : activeCue ? (
                `#${activeCue.id}: ${activeCue.vi || activeCue.zh}`
              ) : (
                '—'
              )}
            </div>
          </div>
        </div>

        {/* Waveform Timeline */}
        <WaveformTimeline
          videoElement={videoElement}
          videoUrl={videoUrl}
          cues={cues}
          activeCueId={activeCue?.id ?? selectedCueId}
          currentTimeMs={currentTimeMs}
          onSeekMs={handleSeekMs}
          onSelectCue={(id) => setSelectedCueId(id)}
          onUpdateCueTiming={(cueId, startMs, endMs) => {
            onReplaceCues(updateCueTiming(cues, cueId, startMs, endMs), [cueId]);
          }}
          onSplitCue={(cueId, splitMs) => {
            const next = splitCueAtTime(cues, cueId, splitMs);
            onReplaceCues(
              next,
              next.map((c) => c.id),
            );
          }}
          onMergeCue={(cueId) => {
            const next = mergeCueWithNext(cues, cueId);
            onReplaceCues(
              next,
              next.map((c) => c.id),
            );
          }}
        />
      </div>

      {/* Right Style, Cover Box & Video Tools Inspector */}
      <StylePanel
        currentTimeMs={currentTimeMs}
        durationMs={videoMeta.durationMs}
        logoFile={logoFile}
        onSelectLogoFile={setLogoFile}
      />

      {/* Client-side ffmpeg.wasm Burn-in Dialog */}
      <VideoBurnInDialog
        open={burnOpen}
        onOpenChange={setBurnOpen}
        videoFile={activeVideoFile}
        logoFile={logoFile}
        videoWidth={videoMeta.width}
        videoHeight={videoMeta.height}
        projectTitle={projectTitle}
        cues={cues}
        style={style}
        blurBox={blurBox}
        videoEdit={videoEdit}
        overlay={overlay}
      />

      {/* Hardsub OCR Dialog (samples cropped frames client-side) */}
      <HardsubOcrDialog
        open={ocrOpen}
        onOpenChange={setOcrOpen}
        videoFile={activeVideoFile}
        cropBox={blurBox}
        geminiApiKey={geminiApiKey}
        onComplete={(extractedCues) => {
          onReplaceCues(
            extractedCues,
            extractedCues.map((c) => c.id),
            true,
          );
        }}
      />

      {/* AI Dubbing (Edge-TTS Vietnamese voices) */}
      <DubbingDialog
        open={dubbingOpen}
        onOpenChange={setDubbingOpen}
        cues={cues}
      />
    </div>
  );
}
