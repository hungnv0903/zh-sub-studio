'use client';

import { useEffect, useRef, useState } from 'react';
import { Merge, Scissors, ZoomIn, ZoomOut } from 'lucide-react';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';
import TimelinePlugin from 'wavesurfer.js/dist/plugins/timeline.esm.js';
import { Button } from '@/components/ui/button';
import type { SubtitleCue } from '@/lib/types';

interface WaveformTimelineProps {
  videoElement: HTMLVideoElement | null;
  videoUrl: string | null;
  cues: SubtitleCue[];
  activeCueId: number | null;
  currentTimeMs: number;
  onSeekMs: (ms: number) => void;
  onSelectCue: (cueId: number) => void;
  onUpdateCueTiming: (cueId: number, startMs: number, endMs: number) => void;
  onSplitCue: (cueId: number, splitMs: number) => void;
  onMergeCue: (cueId: number) => void;
}

const REGION_DEFAULT_COLOR = 'rgba(59, 130, 246, 0.22)';
const REGION_ACTIVE_COLOR = 'rgba(234, 179, 8, 0.36)';

export function WaveformTimeline({
  videoElement,
  videoUrl,
  cues,
  activeCueId,
  currentTimeMs,
  onSeekMs,
  onSelectCue,
  onUpdateCueTiming,
  onSplitCue,
  onMergeCue,
}: WaveformTimelineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const regionsRef = useRef<ReturnType<typeof RegionsPlugin.create> | null>(null);
  const [zoom, setZoom] = useState(50);
  const [ready, setReady] = useState(false);

  const callbacksRef = useRef({
    onSeekMs,
    onSelectCue,
    onUpdateCueTiming,
  });

  useEffect(() => {
    callbacksRef.current = { onSeekMs, onSelectCue, onUpdateCueTiming };
  }, [onSeekMs, onSelectCue, onUpdateCueTiming]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !videoElement || !videoUrl) {
      return;
    }

    const regions = RegionsPlugin.create();
    const timeline = TimelinePlugin.create({ height: 22 });

    const ws = WaveSurfer.create({
      container,
      media: videoElement,
      waveColor: '#64748b',
      progressColor: '#3b82f6',
      cursorColor: '#f59e0b',
      height: 84,
      minPxPerSec: zoom,
      autoScroll: true,
      autoCenter: true,
      plugins: [regions, timeline],
    });

    wsRef.current = ws;
    regionsRef.current = regions;

    ws.on('ready', () => {
      setReady(true);
    });

    ws.on('interaction', (newTimeSec) => {
      callbacksRef.current.onSeekMs(Math.round(newTimeSec * 1000));
    });

    regions.on('region-clicked', (region: Region, e: MouseEvent) => {
      e.stopPropagation();
      const cueId = Number(region.id);
      if (!Number.isNaN(cueId)) {
        callbacksRef.current.onSelectCue(cueId);
        callbacksRef.current.onSeekMs(Math.round(region.start * 1000));
      }
    });

    regions.on('region-updated', (region: Region) => {
      const cueId = Number(region.id);
      if (!Number.isNaN(cueId)) {
        callbacksRef.current.onUpdateCueTiming(
          cueId,
          Math.round(region.start * 1000),
          Math.round(region.end * 1000),
        );
      }
    });

    return () => {
      ws.destroy();
      wsRef.current = null;
      regionsRef.current = null;
      setReady(false);
    };
    // Intentionally exclude `zoom` so dragging the slider updates zoom without recreating WaveSurfer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoElement, videoUrl]);

  // Sync zoom cleanly without destroying waveform
  useEffect(() => {
    if (ready && wsRef.current) {
      wsRef.current.zoom(zoom);
    }
  }, [zoom, ready]);

  // Sync cue regions onto waveform
  useEffect(() => {
    const regions = regionsRef.current;
    if (!regions || !ready) return;

    regions.clearRegions();
    for (const cue of cues) {
      const isActive = cue.id === activeCueId;
      const preview = (cue.vi?.trim() || cue.zh.trim()).slice(0, 24);
      regions.addRegion({
        id: String(cue.id),
        start: cue.startMs / 1000,
        end: Math.max(cue.startMs / 1000 + 0.1, cue.endMs / 1000),
        color: isActive ? REGION_ACTIVE_COLOR : REGION_DEFAULT_COLOR,
        content: `#${cue.id} ${preview}`,
        drag: true,
        resize: true,
      });
    }
  }, [cues, activeCueId, ready]);

  return (
    <div className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            disabled={activeCueId === null}
            onClick={() => {
              if (activeCueId !== null) {
                onSplitCue(activeCueId, currentTimeMs);
              }
            }}
          >
            <Scissors className="size-3.5" />
            Tách dòng
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            disabled={
              activeCueId === null ||
              cues.findIndex((c) => c.id === activeCueId) >= cues.length - 1
            }
            onClick={() => {
              if (activeCueId !== null) {
                onMergeCue(activeCueId);
              }
            }}
          >
            <Merge className="size-3.5" />
            Gộp dòng kế
          </Button>
          {activeCueId !== null ? (
            <span className="ml-1 font-mono text-[11px] text-muted-foreground">
              Đang chọn: #{activeCueId}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Thu nhỏ timeline"
            onClick={() => setZoom((z) => Math.max(20, z - 20))}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <span className="w-12 text-center font-mono text-[11px] text-muted-foreground">
            {zoom}px/s
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Phóng to timeline"
            onClick={() => setZoom((z) => Math.min(200, z + 20))}
          >
            <ZoomIn className="size-3.5" />
          </Button>
        </div>
      </div>

      {!videoUrl ? (
        <div className="flex h-24 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
          Chọn video cục bộ ở phía trên để hiển thị sóng âm & kéo thả mốc thời gian phụ đề.
        </div>
      ) : (
        <div ref={containerRef} className="w-full overflow-x-auto rounded-lg bg-muted/20" />
      )}
    </div>
  );
}
