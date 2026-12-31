'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Merge,
  Mic,
  Plus,
  Redo2,
  Scissors,
  Sparkles,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';
import TimelinePlugin from 'wavesurfer.js/dist/plugins/timeline.esm.js';
import type { CueDubbingPlanItem } from '@/lib/dubbing-engine';
import { msToSrtTime } from '@/lib/subtitle-time';
import type { SubtitleCue } from '@/lib/types';

interface WaveformTimelineProps {
  videoElement: HTMLVideoElement | null;
  videoUrl: string | null;
  cues: SubtitleCue[];
  activeCueId: number | null;
  currentTimeMs: number;
  dubbingEnabled?: boolean;
  dubbingPlan?: CueDubbingPlanItem[];
  staleDubbingCueIds?: Set<number>;
  onSeekMs: (ms: number) => void;
  onSelectCue: (cueId: number) => void;
  onUpdateCueTiming: (cueId: number, startMs: number, endMs: number) => void;
  onSplitCue: (cueId: number, splitMs: number) => void;
  onMergeCue: (cueId: number) => void;
  onAddCue?: () => void;
  onFixOverlaps?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  undoLabel?: string;
  redoLabel?: string;
  onUndo?: () => void;
  onRedo?: () => void;
}

const REGION_DEFAULT_COLOR = 'rgba(51, 53, 57, 0.55)';
const REGION_ACTIVE_COLOR = 'rgba(163, 230, 53, 0.34)';
const REGION_DISABLED_COLOR = 'rgba(24, 26, 30, 0.48)';
const MIN_TIMELINE_ZOOM = 10;
const MAX_TIMELINE_ZOOM = 300;

const SHADOW_BASE_CSS = `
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
  ${SHADOW_BASE_CSS}
`;

const SHADOW_HIDDEN_SCROLLBAR_CSS = `
  .scroll {
    scrollbar-width: none;
  }
  .scroll::-webkit-scrollbar {
    display: none;
    height: 0;
  }
  ${SHADOW_BASE_CSS}
`;

export function WaveformTimeline({
  videoElement,
  videoUrl,
  cues,
  activeCueId,
  currentTimeMs,
  dubbingEnabled,
  dubbingPlan,
  staleDubbingCueIds,
  onSeekMs,
  onSelectCue,
  onUpdateCueTiming,
  onSplitCue,
  onMergeCue,
  onAddCue,
  onFixOverlaps,
  canUndo = false,
  canRedo = false,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
}: WaveformTimelineProps) {
  const timelineSectionRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dubScrollRef = useRef<HTMLDivElement | null>(null);
  const shadowStyleRef = useRef<HTMLStyleElement | null>(null);
  const syncingFromDubRef = useRef(false);
  const wsRef = useRef<WaveSurfer | null>(null);
  const regionsRef = useRef<ReturnType<typeof RegionsPlugin.create> | null>(null);
  const [zoom, setZoom] = useState(50);
  const [ready, setReady] = useState(false);
  const zoomRef = useRef(50);
  const readyRef = useRef(false);
  const pendingZoomAnchorRef = useRef<{
    anchorRatio: number;
    pointerOffsetX: number;
  } | null>(null);
  const [trackWidthPx, setTrackWidthPx] = useState(0);
  const [durationMs, setDurationMs] = useState(0);

  const hasDubbingTrack = Boolean(dubbingPlan && dubbingPlan.length > 0);
  const dubByCueId = useMemo(() => {
    const map = new Map<number, CueDubbingPlanItem>();
    for (const item of dubbingPlan ?? []) {
      map.set(item.cueId, item);
    }
    return map;
  }, [dubbingPlan]);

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

    // Style the internal Shadow DOM horizontal scrollbar (hidden when Track 2 provides the shared bottom bar)
    const wrapper = ws.getWrapper();
    const shadowRoot = wrapper?.getRootNode();
    if (shadowRoot instanceof ShadowRoot) {
      const styleEl = document.createElement('style');
      styleEl.textContent = hasDubbingTrack
        ? SHADOW_HIDDEN_SCROLLBAR_CSS
        : SHADOW_SCROLLBAR_CSS;
      shadowRoot.appendChild(styleEl);
      shadowStyleRef.current = styleEl;
    }

    wsRef.current = ws;
    regionsRef.current = regions;

    const syncMetrics = () => {
      const w = ws.getWrapper();
      if (w) {
        setTrackWidthPx(w.scrollWidth);
      }
      const dur = ws.getDuration();
      if (Number.isFinite(dur) && dur > 0) {
        setDurationMs(Math.round(dur * 1000));
      }
      if (dubScrollRef.current && !syncingFromDubRef.current) {
        dubScrollRef.current.scrollLeft = ws.getScroll();
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && wrapper
        ? new ResizeObserver(() => syncMetrics())
        : null;
    if (resizeObserver && wrapper) {
      resizeObserver.observe(wrapper);
    }

    ws.on('ready', () => {
      setReady(true);
      syncMetrics();
    });

    ws.on('zoom', () => {
      window.requestAnimationFrame(syncMetrics);
    });

    ws.on('redrawcomplete', () => {
      syncMetrics();
    });

    ws.on('scroll', (_start, _end, scrollLeft) => {
      if (!syncingFromDubRef.current && dubScrollRef.current) {
        dubScrollRef.current.scrollLeft = scrollLeft;
      }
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
      resizeObserver?.disconnect();
      shadowStyleRef.current = null;
      ws.destroy();
      wsRef.current = null;
      regionsRef.current = null;
      setReady(false);
    };
    // Intentionally exclude `zoom` and `hasDubbingTrack` so changes don't recreate WaveSurfer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoElement, videoUrl]);

  // Toggle WaveSurfer's internal scrollbar so only 1 shared bottom scrollbar is ever shown
  useEffect(() => {
    if (shadowStyleRef.current) {
      shadowStyleRef.current.textContent = hasDubbingTrack
        ? SHADOW_HIDDEN_SCROLLBAR_CSS
        : SHADOW_SCROLLBAR_CSS;
    }
    if (hasDubbingTrack && wsRef.current && dubScrollRef.current) {
      const w = wsRef.current.getWrapper();
      if (w) setTrackWidthPx(w.scrollWidth);
      dubScrollRef.current.scrollLeft = wsRef.current.getScroll();
    }
  }, [hasDubbingTrack]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  useEffect(() => {
    if (ready && wsRef.current) {
      const ws = wsRef.current;
      const anchor = pendingZoomAnchorRef.current;
      pendingZoomAnchorRef.current = null;
      ws.zoom(zoom);
      if (anchor) {
        window.requestAnimationFrame(() => {
          const w = ws.getWrapper();
          if (!w) return;
          const nextScroll = Math.max(
            0,
            anchor.anchorRatio * w.scrollWidth - anchor.pointerOffsetX,
          );
          ws.setScroll(nextScroll);
          setTrackWidthPx(w.scrollWidth);
          if (dubScrollRef.current) {
            dubScrollRef.current.scrollLeft = nextScroll;
          }
        });
      }
    }
  }, [zoom, ready]);

  // Ctrl + mouse wheel zooms timeline smoothly around pointer; plain wheel pans horizontally
  useEffect(() => {
    const section = timelineSectionRef.current;
    if (!section) return;

    const handleWheel = (e: WheelEvent) => {
      const ws = wsRef.current;
      if (!ws || !readyRef.current) return;

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.deltaY === 0) return;

        const direction = e.deltaY < 0 ? 1 : -1;
        const current = zoomRef.current;
        const rawNext = direction > 0 ? current * 1.18 : current / 1.18;
        let nextZoom = Math.min(
          MAX_TIMELINE_ZOOM,
          Math.max(MIN_TIMELINE_ZOOM, Math.round(rawNext)),
        );
        if (nextZoom === current) {
          nextZoom = Math.min(
            MAX_TIMELINE_ZOOM,
            Math.max(MIN_TIMELINE_ZOOM, current + direction * 2),
          );
        }
        if (nextZoom === current) return;

        const tracksEl = containerRef.current;
        const wrapper = ws.getWrapper();
        if (tracksEl && wrapper && wrapper.scrollWidth > 0) {
          const rect = tracksEl.getBoundingClientRect();
          const pointerOffsetX = Math.min(
            rect.width,
            Math.max(0, e.clientX - rect.left),
          );
          const anchorRatio =
            (ws.getScroll() + pointerOffsetX) / wrapper.scrollWidth;
          pendingZoomAnchorRef.current = { anchorRatio, pointerOffsetX };
        }

        zoomRef.current = nextZoom;
        setZoom(nextZoom);
        return;
      }

      // Plain mouse wheel pans timeline left/right smoothly
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta === 0) return;
      e.preventDefault();
      const nextScroll = Math.max(0, ws.getScroll() + delta);
      ws.setScroll(nextScroll);
      if (dubScrollRef.current) {
        dubScrollRef.current.scrollLeft = nextScroll;
      }
    };

    section.addEventListener('wheel', handleWheel, { passive: false });
    return () => section.removeEventListener('wheel', handleWheel);
  }, []);

  useEffect(() => {
    const regions = regionsRef.current;
    if (!regions || !ready) return;

    regions.clearRegions();
    for (const cue of cues) {
      const isDisabled = Boolean(cue.disabled);
      const isActive = cue.id === activeCueId;
      const preview = (cue.vi?.trim() || cue.zh.trim()).replace(/\s+/g, ' ');
      const label = document.createElement('span');
      label.textContent = isDisabled
        ? `#${cue.id} (Ẩn) ${preview}`
        : `#${cue.id} ${preview}`;
      label.style.fontSize = '10px';
      label.style.lineHeight = '1.2';
      label.style.whiteSpace = 'nowrap';
      label.style.overflow = 'hidden';
      label.style.textOverflow = 'ellipsis';
      label.style.display = 'block';
      label.style.maxWidth = '100%';
      label.style.padding = '2px 4px';
      label.style.boxSizing = 'border-box';
      label.style.color = isDisabled
        ? '#777A82'
        : isActive
          ? '#EDFFC2'
          : '#E2E2E8';
      if (isDisabled) {
        label.style.textDecoration = 'line-through';
        label.style.opacity = '0.6';
      }
      label.style.pointerEvents = 'none';

      regions.addRegion({
        id: String(cue.id),
        start: cue.startMs / 1000,
        end: Math.max(cue.startMs / 1000 + 0.1, cue.endMs / 1000),
        color: isDisabled
          ? REGION_DISABLED_COLOR
          : isActive
            ? REGION_ACTIVE_COLOR
            : REGION_DEFAULT_COLOR,
        content: label,
        drag: true,
        resize: true,
      });
    }
  }, [cues, activeCueId, ready]);

  const activeCue = cues.find((c) => c.id === activeCueId) ?? null;

  return (
    <section
      ref={timelineSectionRef}
      className="shrink-0 bg-surface-low border-t border-outline-variant/70 px-2 sm:px-2.5 py-1 space-y-1"
    >
      {/* Compact Timeline Toolbar */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-h-[26px]">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap min-w-0">
          {onUndo && onRedo ? (
            <>
              <button
                type="button"
                disabled={!canUndo}
                aria-label="Hoàn tác (Ctrl+Z)"
                title={
                  canUndo && undoLabel
                    ? `Hoàn tác: ${undoLabel} (Ctrl+Z)`
                    : 'Hoàn tác (Ctrl+Z)'
                }
                onClick={onUndo}
                className="shrink-0 h-6 w-6 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <Undo2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                aria-label="Làm lại (Ctrl+Y)"
                title={
                  canRedo && redoLabel
                    ? `Làm lại: ${redoLabel} (Ctrl+Y)`
                    : 'Làm lại (Ctrl+Y)'
                }
                onClick={onRedo}
                className="shrink-0 h-6 w-6 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest hover:text-primary disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <Redo2 className="h-3 w-3" />
              </button>
              <span
                aria-hidden="true"
                className="mx-0.5 h-3.5 w-px bg-outline-variant/70 shrink-0"
              />
            </>
          ) : null}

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

        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          {activeCue ? (
            <span className="font-mono text-[11px] text-primary tabular-nums hidden sm:inline">
              #{activeCue.id} ({msToSrtTime(activeCue.startMs).slice(3, 11)} -{' '}
              {msToSrtTime(activeCue.endMs).slice(3, 11)})
            </span>
          ) : null}

          <div
            className="flex items-center gap-0.5 sm:gap-1 text-on-surface-variant"
            title="Giữ Ctrl + lăn chuột trên timeline để kéo dài / thu ngắn (lăn chuột thường để trượt ngang)"
          >
            <span className="hidden md:inline text-[10px] text-on-surface-variant/70 mr-1">
              Ctrl + lăn
            </span>
            <button
              type="button"
              aria-label="Thu nhỏ timeline"
              onClick={() =>
                setZoom((z) => Math.max(MIN_TIMELINE_ZOOM, z - 20))
              }
              className="h-6 w-6 rounded-full hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="w-10 sm:w-12 text-center font-mono text-[10px] sm:text-[11px] tabular-nums">
              {zoom}px/s
            </span>
            <button
              type="button"
              aria-label="Phóng to timeline"
              onClick={() =>
                setZoom((z) => Math.min(MAX_TIMELINE_ZOOM, z + 20))
              }
              className="h-6 w-6 rounded-full hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Unified CapCut-style Multi-Track Container (1 shared time axis & 1 horizontal scrollbar) */}
      <div className="rounded-lg bg-surface-lowest border border-outline-variant/60 px-1.5 py-1">
        {!videoUrl ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 timeline-scrollbar">
            {cues.slice(0, 16).map((cue) => {
              const isActive = cue.id === activeCueId;
              const dubItem = dubByCueId.get(cue.id);
              return (
                <button
                  key={cue.id}
                  type="button"
                  onClick={() => {
                    onSelectCue(cue.id);
                    onSeekMs(cue.startMs);
                  }}
                  className={`shrink-0 max-w-[160px] rounded px-2 py-1 font-mono text-[10px] text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container border border-primary/50'
                      : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                  }`}
                >
                  <div className="truncate">
                    #{cue.id} {cue.vi?.trim() || cue.zh.trim() || '(trống)'}
                  </div>
                  {dubItem ? (
                    <div className="mt-0.5 h-1 rounded-full bg-coral/80" />
                  ) : null}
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
          <div className="flex items-stretch">
            {/* Compact left track labels when AI Dubbing track is active */}
            {hasDubbingTrack ? (
              <div className="w-[50px] sm:w-[62px] shrink-0 mr-1 sm:mr-1.5 pr-1 sm:pr-1.5 border-r border-outline-variant/50 flex flex-col justify-between select-none">
                <div className="h-[50px] flex items-end pb-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-on-surface-variant">
                    <Captions className="h-3 w-3 text-primary shrink-0" />
                    Sub
                  </span>
                </div>
                <div className="h-[27px] flex items-center pb-1">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                      dubbingEnabled ? 'text-coral' : 'text-on-surface-variant/70'
                    }`}
                    title={
                      dubbingEnabled
                        ? 'Track Lồng tiếng AI đang bật'
                        : 'Track Lồng tiếng AI đang tạm tắt'
                    }
                  >
                    <Mic className="h-3 w-3 shrink-0" />
                    Voice
                  </span>
                </div>
              </div>
            ) : null}

            {/* Right shared-axis tracks column */}
            <div className="flex-1 min-w-0">
              {/* Track 1: Waveform + Subtitle Regions */}
              <div ref={containerRef} className="w-full rounded bg-surface-lowest" />

              {/* Track 2: AI Voiceover — pixel-aligned 1:1 with Track 1 & shared bottom scrollbar */}
              {hasDubbingTrack ? (
                <div
                  ref={dubScrollRef}
                  onScroll={(e) => {
                    const ws = wsRef.current;
                    if (!ws) return;
                    syncingFromDubRef.current = true;
                    ws.setScroll(e.currentTarget.scrollLeft);
                    window.requestAnimationFrame(() => {
                      syncingFromDubRef.current = false;
                    });
                  }}
                  className="w-full overflow-x-auto timeline-scrollbar border-t border-outline-variant/40 pt-0.5"
                >
                  <div
                    style={{
                      width: trackWidthPx > 0 ? `${trackWidthPx}px` : '100%',
                    }}
                    onClick={(e) => {
                      if (durationMs <= 0) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0) return;
                      const ratio = Math.min(
                        1,
                        Math.max(0, (e.clientX - rect.left) / rect.width),
                      );
                      onSeekMs(Math.round(ratio * durationMs));
                    }}
                    className="relative h-[22px] bg-surface-lowest cursor-pointer"
                  >
                    {/* Synced vertical playhead running straight down from Track 1 */}
                    {durationMs > 0 ? (
                      <div
                        aria-hidden="true"
                        style={{
                          left: `${Math.min(100, Math.max(0, (currentTimeMs / durationMs) * 100))}%`,
                        }}
                        className="pointer-events-none absolute top-0 bottom-0 z-20 w-[1.5px] bg-primary"
                      />
                    ) : null}

                    {/* Segment blocks aligned 1:1 to each cue's startMs..endMs above */}
                    {durationMs > 0
                      ? cues.map((cue) => {
                          const item = dubByCueId.get(cue.id);
                          if (!item) return null;

                          const startMs = cue.startMs;
                          const endMs = Math.max(cue.startMs + 100, cue.endMs);
                          const leftPct = (startMs / durationMs) * 100;
                          const widthPct = ((endMs - startMs) / durationMs) * 100;
                          const isActive = cue.id === activeCueId;
                          const isStale = staleDubbingCueIds?.has(cue.id) ?? false;

                          return (
                            <button
                              key={cue.id}
                              type="button"
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectCue(cue.id);
                                onSeekMs(cue.startMs);
                              }}
                              title={
                                isStale
                                  ? `Lồng tiếng #${cue.id} — Nội dung vừa sửa, cần tạo lại`
                                  : `Lồng tiếng #${cue.id} (${(item.effectiveDurationMs / 1000).toFixed(1)}s · ${item.playbackRate.toFixed(2)}×)`
                              }
                              className={`absolute top-[2px] bottom-[2px] rounded-[4px] px-1 font-mono text-[9px] leading-none flex items-center overflow-hidden whitespace-nowrap border transition-colors cursor-pointer ${
                                !dubbingEnabled
                                  ? 'bg-surface-container/60 text-on-surface-variant/60 border-outline-variant/40'
                                  : isActive
                                    ? 'bg-coral-container text-on-coral-container border-coral z-10'
                                    : isStale
                                      ? 'bg-sky-accent/20 text-sky-accent border-sky-accent/60 hover:bg-sky-accent/30'
                                      : 'bg-coral/22 text-on-coral-container/90 border-coral/40 hover:bg-coral/35'
                              }`}
                            >
                              <span className="truncate">
                                #{cue.id}
                                {item.playbackRate > 1.04
                                  ? ` · ${item.playbackRate.toFixed(1)}×`
                                  : ''}
                              </span>
                            </button>
                          );
                        })
                      : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
