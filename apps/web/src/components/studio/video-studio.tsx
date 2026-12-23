'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film, Move, Pause, Play, Video } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useEditorStyleStore } from '@/lib/editor-store';
import {
  drawSubtitleOnCanvas,
  generateStyledAss,
} from '@/lib/subtitle-style';
import {
  findActiveCue,
  mergeCueWithNext,
  msToSrtTime,
  splitCueAtTime,
  updateCueTiming,
} from '@/lib/subtitle-time';
import type { SubtitleCue } from '@/lib/types';
import { StylePanel } from './style-panel';
import { VideoBurnInDialog } from './video-burn-in-dialog';
import { WaveformTimeline } from './waveform-timeline';

interface VideoStudioProps {
  projectTitle: string;
  cues: SubtitleCue[];
  onReplaceCues: (nextCues: SubtitleCue[], changedCueIds?: number[]) => void;
}

type DragMode = 'subtitle' | 'blur-move' | 'blur-resize' | null;

export function VideoStudio({
  projectTitle,
  cues,
  onReplaceCues,
}: VideoStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState({ width: 1280, height: 720, durationMs: 0 });
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedCueId, setSelectedCueId] = useState<number | null>(
    cues[0]?.id ?? null,
  );
  const [burnOpen, setBurnOpen] = useState(false);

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
  const updateStyle = useEditorStyleStore((s) => s.updateStyle);
  const updateBlurBox = useEditorStyleStore((s) => s.updateBlurBox);

  // Clean up object URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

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

  // Draw live WYSIWYG subtitle overlay on Canvas using shared normalized style schema
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawSubtitleOnCanvas(ctx, previewText, canvas.width, canvas.height, style);
  }, [previewText, style, videoMeta.width, videoMeta.height]);

  // Pointer drag/resize handler for subtitle position & Blur Box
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
  }, [updateStyle, updateBlurBox]);

  const handleSelectVideoFile = (file: File | null) => {
    if (!file) return;
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoUrl(nextUrl);
    setCurrentTimeMs(0);
    setPlaying(false);
  };

  const handleTogglePlay = async () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      await el.play();
    } else {
      el.pause();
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
      videoMeta.width,
      videoMeta.height,
      projectTitle,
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
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_310px]">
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
              {videoFile ? 'Đổi video cục bộ' : 'Chọn video cục bộ'}
            </Button>
            {videoFile ? (
              <Badge variant="secondary" className="max-w-52 truncate text-[11px]">
                {videoFile.name} · {videoMeta.width}×{videoMeta.height}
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
              disabled={!videoFile || cues.length === 0}
            >
              <Film className="size-3.5" />
              Burn-in MP4
            </Button>
          </div>
        </div>

        {/* WYSIWYG Video + Canvas + Blur Box Stage */}
        <div className="overflow-hidden rounded-xl border bg-zinc-950">
          <div
            ref={stageRef}
            className="relative mx-auto flex aspect-video w-full select-none items-center justify-center overflow-hidden bg-zinc-950"
          >
            {videoUrl ? (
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
                  setCurrentTimeMs(Math.round(e.currentTarget.currentTime * 1000));
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 text-center text-zinc-400">
                <Video className="size-10 opacity-60" />
                <p className="text-sm font-medium text-zinc-200">
                  Xem trước phụ đề WYSIWYG
                </p>
                <p className="max-w-sm text-xs">
                  Chọn video MP4/WebM từ máy để kéo thả vị trí phụ đề, căn khung làm mờ Blur Box và đồng bộ sóng âm timeline.
                </p>
              </div>
            )}

            {/* Draggable & Resizable Blur Box Preview */}
            {blurBox.enabled ? (
              <div
                style={{
                  left: `${blurBox.x * 100}%`,
                  top: `${blurBox.y * 100}%`,
                  width: `${blurBox.width * 100}%`,
                  height: `${blurBox.height * 100}%`,
                  backdropFilter: `blur(${blurBox.blurStrength}px)`,
                  WebkitBackdropFilter: `blur(${blurBox.blurStrength}px)`,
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
                className="absolute z-10 cursor-move rounded border border-dashed border-sky-400/90 bg-white/10"
              >
                <span className="pointer-events-none absolute top-1 left-1 rounded bg-sky-500/80 px-1 py-0.5 text-[9px] font-medium text-white">
                  Blur Box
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

            {/* Live Canvas 2D Subtitle Renderer */}
            <canvas
              ref={canvasRef}
              width={videoMeta.width}
              height={videoMeta.height}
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
              {activeCue ? `#${activeCue.id}: ${activeCue.vi || activeCue.zh}` : '—'}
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

      {/* Right Style & Blur Box Inspector */}
      <StylePanel />

      {/* Client-side ffmpeg.wasm Burn-in Dialog */}
      <VideoBurnInDialog
        open={burnOpen}
        onOpenChange={setBurnOpen}
        videoFile={videoFile}
        videoWidth={videoMeta.width}
        videoHeight={videoMeta.height}
        projectTitle={projectTitle}
        cues={cues}
        style={style}
        blurBox={blurBox}
      />
    </div>
  );
}
