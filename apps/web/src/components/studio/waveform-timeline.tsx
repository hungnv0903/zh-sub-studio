'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Merge,
  Plus,
  Scissors,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';
import TimelinePlugin from 'wavesurfer.js/dist/plugins/timeline.esm.js';
import { msToSrtTime } from '@/lib/subtitle-time';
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
  onAddCue?: () => void;
  onFixOverlaps?: () => void;
}

const REGION_DEFAULT_COLOR = 'rgba(51, 53, 57, 0.55)';
const REGION_ACTIVE_COLOR = 'rgba(163, 230, 53, 0.34)';

const SHADOW_SCROLLBAR_CSS = `
  .scroll {
    scrollbar-width: thin;
    scrollbar-color: #3a3d44 transparent;
  }
  .scroll::-webkit-scrollbar {
    height: 5px;
  }
  .scroll::-webkit-scrollbar-track {
    background: transparent;
  }
  .scroll::-webkit-scrollbar-thumb {
    background: #3a3d44;
    border-radius: 9999px;
  }
  .scroll::-webkit-scrollbar-thumb:hover {
    background: #A3E635;
  }
  .wrapper {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  [part~="region-content"] {
    font-size: 10px !important;
    line-height: 1.2 !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
    padding: 2px 4px !important;
    margin: 0 !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    pointer-events: none;
  }
`;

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
  onAddCue,
  onFixOverlaps,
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
    const timeline = TimelinePlugin.create({
      height: 14,
      style: { fontSize: '9px', color: '#AAABB0' },
    });

    const ws = WaveSurfer.create({
      container,
      media: videoElement,
      waveColor: '#4B4E56',
      progressColor: '#A3E635',
      cursorColor: '#A3E635',
      height: 36,
      minPxPerSec: zoom,
      autoScroll: true,
      autoCenter: true,
      plugins: [regions, timeline],
    });

    // Style the internal Shadow DOM horizontal scrollbar so it matches the dark theme
    const shadowRoot = ws.getWrapper()?.getRootNode();
    if (shadowRoot instanceof ShadowRoot) {
      const styleEl = document.createElement('style');
      styleEl.textContent = SHADOW_SCROLLBAR_CSS;
      shadowRoot.appendChild(styleEl);
    }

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

  useEffect(() => {
    if (ready && wsRef.current) {
      wsRef.current.zoom(zoom);
    }
  }, [zoom, ready]);

  useEffect(() => {
    const regions = regionsRef.current;
    if (!regions || !ready) return;

    regions.clearRegions();
    for (const cue of cues) {
      const isActive = cue.id === activeCueId;
      const preview = (cue.vi?.trim() || cue.zh.trim()).replace(/\s+/g, ' ');
      const label = document.createElement('span');
      label.textContent = `#${cue.id} ${preview}`;
      label.style.fontSize = '10px';
      label.style.lineHeight = '1.2';
      label.style.whiteSpace = 'nowrap';
      label.style.overflow = 'hidden';
      label.style.textOverflow = 'ellipsis';
      label.style.display = 'block';
      label.style.maxWidth = '100%';
      label.style.padding = '2px 4px';
      label.style.boxSizing = 'border-box';
      label.style.color = isActive ? '#EDFFC2' : '#E2E2E8';
      label.style.pointerEvents = 'none';

      regions.addRegion({
        id: String(cue.id),
        start: cue.startMs / 1000,
        end: Math.max(cue.startMs / 1000 + 0.1, cue.endMs / 1000),
        color: isActive ? REGION_ACTIVE_COLOR : REGION_DEFAULT_COLOR,
        content: label,
        drag: true,
        resize: true,
      });
    }
  }, [cues, activeCueId, ready]);

  const activeCue = cues.find((c) => c.id === activeCueId) ?? null;

  return (
    <section className="shrink-0 bg-surface-low border-t border-outline-variant/70 px-2.5 py-1 space-y-1">
      {/* Compact Timeline Toolbar */}
      <div className="flex items-center justify-between gap-2 min-h-[26px]">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            disabled={activeCueId === null}
            onClick={() => {
              if (activeCueId !== null) {
                onSplitCue(activeCueId, currentTimeMs);
              }
            }}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-surface-high px-2.5 py-0.5 h-6 text-[11px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Scissors className="h-3 w-3" />
            Tách
          </button>

          <button
            type="button"
            disabled={
              activeCueId === null ||
              cues.findIndex((c) => c.id === activeCueId) >= cues.length - 1
            }
            onClick={() => {
              if (activeCueId !== null) {
                onMergeCue(activeCueId);
              }
            }}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-surface-high px-2.5 py-0.5 h-6 text-[11px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Merge className="h-3 w-3" />
            Gộp
          </button>

          {onAddCue ? (
            <button
              type="button"
              onClick={onAddCue}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-surface-high px-2.5 py-0.5 h-6 text-[11px] font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Thêm
            </button>
          ) : null}

          {onFixOverlaps ? (
            <button
              type="button"
              onClick={onFixOverlaps}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-surface-high px-2.5 py-0.5 h-6 text-[11px] font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-coral" />
              Sửa chồng mốc
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {activeCue ? (
            <span className="font-mono text-[11px] text-primary tabular-nums hidden sm:inline">
              #{activeCue.id} ({msToSrtTime(activeCue.startMs).slice(3, 11)} -{' '}
              {msToSrtTime(activeCue.endMs).slice(3, 11)})
            </span>
          ) : null}

          <div className="flex items-center gap-1 text-on-surface-variant">
            <button
              type="button"
              aria-label="Thu nhỏ timeline"
              onClick={() => setZoom((z) => Math.max(20, z - 20))}
              className="h-6 w-6 rounded-full hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="w-11 text-center font-mono text-[11px] tabular-nums">
              {zoom}px/s
            </span>
            <button
              type="button"
              aria-label="Phóng to timeline"
              onClick={() => setZoom((z) => Math.min(200, z + 20))}
              className="h-6 w-6 rounded-full hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Slim Track Container (no duplicate outer horizontal scrollbar) */}
      <div className="rounded-lg bg-surface-lowest border border-outline-variant/60 px-1.5 py-1">
        {!videoUrl ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {cues.slice(0, 12).map((cue) => {
              const isActive = cue.id === activeCueId;
              return (
                <button
                  key={cue.id}
                  type="button"
                  onClick={() => {
                    onSelectCue(cue.id);
                    onSeekMs(cue.startMs);
                  }}
                  className={`shrink-0 max-w-[160px] rounded px-2 py-1 font-mono text-[10px] truncate transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container border border-primary/50'
                      : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                  }`}
                >
                  #{cue.id} {cue.vi?.trim() || cue.zh.trim() || '(trống)'}
                </button>
              );
            })}
            {cues.length === 0 ? (
              <span className="text-[11px] text-on-surface-variant px-2 py-0.5">
                Chưa có dòng phụ đề nào.
              </span>
            ) : null}
          </div>
        ) : (
          <div ref={containerRef} className="w-full rounded bg-surface-lowest" />
        )}
      </div>
    </section>
  );
}
