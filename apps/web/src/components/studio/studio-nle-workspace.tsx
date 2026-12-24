'use client';

import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Blend,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LocateFixed,
  Maximize2,
  Mic,
  Minimize2,
  Move,
  Pause,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  ScanText,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Type,
  Undo2,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiClient } from '@/lib/api-client';
import { useEditorStyleStore } from '@/lib/editor-store';
import {
  STYLE_PRESETS,
  drawSubtitleOnCanvas,
  generateStyledAss,
  hexToRgba,
  resolveOutputDimensions,
  type AspectRatioPreset,
  type SubtitleAnimation,
} from '@/lib/subtitle-style';
import {
  addCueAfter,
  clampOverlapsClient,
  cleanCuesTrailingPunctuation,
  findActiveCue,
  mergeCueWithNext,
  msToSrtTime,
  splitCueAtTime,
  updateCueTiming,
} from '@/lib/subtitle-time';
import {
  TRANSLATION_PRESET_LABELS,
  type GlossaryEntry,
  type LintIssue,
  type ProjectDetail,
  type PronounRule,
  type SubtitleCue,
  type TranslationPresetId,
} from '@/lib/types';
import { DubbingDialog } from './dubbing-dialog';
import { GlossaryPanel } from './glossary-panel';
import { HardsubOcrDialog } from './hardsub-ocr-dialog';
import { VideoBurnInDialog } from './video-burn-in-dialog';
import { WaveformTimeline } from './waveform-timeline';

interface StudioNleWorkspaceProps {
  project: ProjectDetail;
  externalVideoFile: File | null;
  geminiApiKey?: string;
  isTranslating: boolean;
  startingTranslation: boolean;
  savingCues: boolean;
  extractingGlossary: boolean;
  savingGlossary: boolean;
  issuesByCueId: Map<number, LintIssue[]>;
  qaCounts: { errors: number; warnings: number; total: number };
  burnTriggerSeq: number;
  onSelectLocalVideo: (file: File) => void;
  onChangePreset: (preset: TranslationPresetId) => void;
  onStartTranslation: () => void;
  onAutoSplitLongCues: () => void;
  onChangeVi: (cueId: number, value: string) => void;
  onReplaceCues: (
    nextCues: SubtitleCue[],
    changedCueIds?: number[],
    forceFullReplace?: boolean,
  ) => void;
  onRequestRewrite: (cue: SubtitleCue) => void;
  onExtractGlossary: () => Promise<void>;
  onSaveGlossary: (
    glossary: GlossaryEntry[],
    pronounRules: PronounRule[],
  ) => Promise<void>;
  onNotify: (message: string) => void;
}

const SPLIT_RATIO_KEY = 'busub:split-left-ratio:v1';
const DEFAULT_LEFT_PCT = 40;
const MIN_LEFT_PCT = 26;
const MAX_LEFT_PCT = 54;

type LeftPanelTab = 'script' | 'glossary';
type InspectorTab = 'preset' | 'blur' | 'style' | 'voice';
type QaFilter = 'all' | 'issues' | 'errors' | 'untranslated';
type DragMode =
  | 'subtitle'
  | 'blur-move'
  | 'blur-resize-n'
  | 'blur-resize-s'
  | 'blur-resize-e'
  | 'blur-resize-w'
  | 'blur-resize-nw'
  | 'blur-resize-ne'
  | 'blur-resize-sw'
  | 'blur-resize-se'
  | 'logo-move'
  | null;

const MIN_BLUR_W = 0.08;
const MIN_BLUR_H = 0.04;

const BLUR_RESIZE_HANDLES: Array<{
  mode: Exclude<DragMode, 'subtitle' | 'blur-move' | 'logo-move' | null>;
  className: string;
  label: string;
}> = [
  // 4 edges (wide hit area for effortless dragging)
  {
    mode: 'blur-resize-n',
    className: 'left-2 right-2 -top-1 h-2 cursor-ns-resize',
    label: 'Kéo cạnh trên',
  },
  {
    mode: 'blur-resize-s',
    className: 'left-2 right-2 -bottom-1 h-2 cursor-ns-resize',
    label: 'Kéo cạnh dưới',
  },
  {
    mode: 'blur-resize-w',
    className: 'top-2 bottom-2 -left-1 w-2 cursor-ew-resize',
    label: 'Kéo cạnh trái',
  },
  {
    mode: 'blur-resize-e',
    className: 'top-2 bottom-2 -right-1 w-2 cursor-ew-resize',
    label: 'Kéo cạnh phải',
  },
  // 4 corners (visible sleek sky-blue dots)
  {
    mode: 'blur-resize-nw',
    className: '-left-1.5 -top-1.5 h-3 w-3 rounded-full bg-sky-accent border border-white/90 cursor-nwse-resize shadow',
    label: 'Kéo góc trên trái',
  },
  {
    mode: 'blur-resize-ne',
    className: '-right-1.5 -top-1.5 h-3 w-3 rounded-full bg-sky-accent border border-white/90 cursor-nesw-resize shadow',
    label: 'Kéo góc trên phải',
  },
  {
    mode: 'blur-resize-sw',
    className: '-left-1.5 -bottom-1.5 h-3 w-3 rounded-full bg-sky-accent border border-white/90 cursor-nesw-resize shadow',
    label: 'Kéo góc dưới trái',
  },
  {
    mode: 'blur-resize-se',
    className: '-right-1.5 -bottom-1.5 h-3 w-3 rounded-full bg-sky-accent border border-white/90 cursor-nwse-resize shadow',
    label: 'Kéo góc dưới phải',
  },
];

const ASPECT_OPTIONS: Array<{ value: AspectRatioPreset; label: string }> = [
  { value: '9:16', label: '9:16' },
  { value: '16:9', label: '16:9' },
  { value: '1:1', label: '1:1' },
  { value: 'original', label: 'Gốc' },
];

const RULE_SHORT_LABELS: Record<LintIssue['code'], string> = {
  LINE_TOO_LONG: '>42kt',
  CPS_TOO_HIGH: 'CPS',
  TIMESTAMP_OVERLAP: 'Chồng',
  UNTRANSLATED_HANZI: 'Hán',
};

const STAGE_ASPECT_CLASS: Record<AspectRatioPreset, string> = {
  original: 'aspect-video max-w-full max-h-full w-auto h-auto',
  '16:9': 'aspect-video max-w-full max-h-full w-auto h-auto',
  '9:16': 'aspect-[9/16] max-h-full max-w-full h-full w-auto mx-auto',
  '1:1': 'aspect-square max-h-full max-w-full h-full w-auto mx-auto',
};

export function StudioNleWorkspace({
  project,
  externalVideoFile,
  geminiApiKey,
  isTranslating,
  startingTranslation,
  savingCues,
  extractingGlossary,
  savingGlossary,
  issuesByCueId,
  qaCounts,
  burnTriggerSeq,
  onSelectLocalVideo,
  onChangePreset,
  onStartTranslation,
  onAutoSplitLongCues,
  onChangeVi,
  onReplaceCues,
  onRequestRewrite,
  onExtractGlossary,
  onSaveGlossary,
  onNotify,
}: StudioNleWorkspaceProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const cueListRef = useRef<HTMLDivElement | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<{ startX: number; startPct: number } | null>(null);

  const [leftTab, setLeftTab] = useState<LeftPanelTab>('script');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('preset');
  const [qaFilter, setQaFilter] = useState<QaFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [autoFollowPlayback, setAutoFollowPlayback] = useState(true);
  const [theaterMode, setTheaterMode] = useState(false);
  const [leftPct, setLeftPct] = useState<number>(DEFAULT_LEFT_PCT);

  // Restore saved split ratio client-side after mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SPLIT_RATIO_KEY);
      if (!raw) return;
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= MIN_LEFT_PCT && parsed <= MAX_LEFT_PCT) {
        const timer = window.setTimeout(() => setLeftPct(parsed), 0);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // Ignore storage errors
    }
    return undefined;
  }, []);

  const [localVideoFile, setLocalVideoFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const [videoMeta, setVideoMeta] = useState({
    width: 1280,
    height: 720,
    durationMs: 0,
  });
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedCueId, setSelectedCueId] = useState<number | null>(
    project.cues[0]?.id ?? null,
  );

  const [burnOpen, setBurnOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [dubbingOpen, setDubbingOpen] = useState(false);

  const activeVideoFile = externalVideoFile ?? localVideoFile;

  const lastBurnSeqRef = useRef(burnTriggerSeq);
  useEffect(() => {
    if (burnTriggerSeq > lastBurnSeqRef.current) {
      lastBurnSeqRef.current = burnTriggerSeq;
      const timer = window.setTimeout(() => {
        if (!activeVideoFile) {
          onNotify('Hãy chọn video MP4 cục bộ trước khi xuất Burn-in MP4.');
          videoInputRef.current?.click();
        } else {
          setBurnOpen(true);
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burnTriggerSeq]);

  // Strict Mode-safe URL.createObjectURL / revokeObjectURL lifecycle
  useEffect(() => {
    if (!activeVideoFile) return;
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
    if (!logoFile) return;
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

  const activePresetId = useEditorStyleStore((s) => s.activePresetId);
  const style = useEditorStyleStore((s) => s.style);
  const blurBox = useEditorStyleStore((s) => s.blurBox);
  const videoEdit = useEditorStyleStore((s) => s.videoEdit);
  const overlay = useEditorStyleStore((s) => s.overlay);
  const setPreset = useEditorStyleStore((s) => s.setPreset);
  const updateStyle = useEditorStyleStore((s) => s.updateStyle);
  const updateBlurBox = useEditorStyleStore((s) => s.updateBlurBox);
  const updateVideoEdit = useEditorStyleStore((s) => s.updateVideoEdit);
  const updateOverlay = useEditorStyleStore((s) => s.updateOverlay);
  const resetStyle = useEditorStyleStore((s) => s.resetStyle);

  const outputDims = useMemo(
    () =>
      resolveOutputDimensions(
        videoMeta.width,
        videoMeta.height,
        videoEdit.aspectRatio,
      ),
    [videoMeta.width, videoMeta.height, videoEdit.aspectRatio],
  );

  // Sync volume & mute onto <video>
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = videoEdit.muted;
    el.volume = Math.min(1, Math.max(0, videoEdit.volume));
  }, [videoEdit.muted, videoEdit.volume, videoElement]);

  const cues = project.cues;
  const activeTimeCue = useMemo(
    () => findActiveCue(cues, currentTimeMs),
    [cues, currentTimeMs],
  );

  const focusedCue = useMemo(() => {
    if (autoFollowPlayback && playing && activeTimeCue) {
      return activeTimeCue;
    }
    if (selectedCueId !== null) {
      const found = cues.find((c) => c.id === selectedCueId);
      if (found) return found;
    }
    return activeTimeCue ?? cues[0] ?? null;
  }, [autoFollowPlayback, playing, cues, selectedCueId, activeTimeCue]);

  const activePlaybackCueId = activeTimeCue?.id ?? null;

  // Auto-scroll inner cue list to keep the currently playing subtitle centered
  useEffect(() => {
    if (!autoFollowPlayback || !playing || leftTab !== 'script' || activePlaybackCueId === null) {
      return;
    }
    if (document.activeElement?.tagName === 'TEXTAREA') {
      return;
    }
    const container = cueListRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-cue-id="${activePlaybackCueId}"]`,
    );
    if (!target) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const offsetInside =
      targetRect.top - containerRect.top + container.scrollTop;
    const nextScrollTop = Math.max(
      0,
      offsetInside - container.clientHeight / 2 + target.offsetHeight / 2,
    );
    container.scrollTo({ top: nextScrollTop, behavior: 'smooth' });
  }, [autoFollowPlayback, playing, leftTab, activePlaybackCueId]);

  const previewCue = activeTimeCue ?? (videoUrl ? undefined : focusedCue ?? undefined);
  const previewText = previewCue ? previewCue.vi?.trim() || previewCue.zh : '';

  const activeCueProgress = useMemo(() => {
    if (!previewCue) return 0.5;
    const duration = previewCue.endMs - previewCue.startMs;
    if (duration <= 0) return 0.5;
    return Math.min(1, Math.max(0, (currentTimeMs - previewCue.startMs) / duration));
  }, [previewCue, currentTimeMs]);

  // Draw live Canvas subtitle & pinned title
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
        if (e.shiftKey) useEditorStyleStore.temporal.getState().redo();
        else useEditorStyleStore.temporal.getState().undo();
        useEditorStyleStore.getState().markDirty();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (isEditing) return;
        e.preventDefault();
        useEditorStyleStore.temporal.getState().redo();
        useEditorStyleStore.getState().markDirty();
        return;
      }

      if (e.key === 'Escape' && theaterMode) {
        e.preventDefault();
        setTheaterMode(false);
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
  }, [theaterMode]);

  // Split-pane divider pointer handlers
  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = splitDragRef.current;
      const row = workspaceRowRef.current;
      if (!drag || !row) return;
      const rect = row.getBoundingClientRect();
      if (rect.width <= 0) return;
      const deltaPct = ((e.clientX - drag.startX) / rect.width) * 100;
      const nextPct = Math.min(
        MAX_LEFT_PCT,
        Math.max(MIN_LEFT_PCT, drag.startPct + deltaPct),
      );
      setLeftPct(Math.round(nextPct * 10) / 10);
    };
    const handleUp = () => {
      if (!splitDragRef.current) return;
      splitDragRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, []);

  // Persist split ratio to localStorage whenever changed
  useEffect(() => {
    try {
      window.localStorage.setItem(SPLIT_RATIO_KEY, String(leftPct));
    } catch {
      // Ignore storage errors
    }
  }, [leftPct]);

  // Drag/resize pointer handlers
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
      } else if (drag.mode.startsWith('blur-resize-')) {
        const dir = drag.mode.slice('blur-resize-'.length);
        let nextX = drag.initialX;
        let nextY = drag.initialY;
        let nextW = drag.initialW;
        let nextH = drag.initialH;

        if (dir.includes('w')) {
          const maxLeft = drag.initialX + drag.initialW - MIN_BLUR_W;
          nextX = Math.min(maxLeft, Math.max(0, drag.initialX + dx));
          nextW = drag.initialX + drag.initialW - nextX;
        }
        if (dir.includes('e')) {
          nextW = Math.min(1 - drag.initialX, Math.max(MIN_BLUR_W, drag.initialW + dx));
        }
        if (dir.includes('n')) {
          const maxTop = drag.initialY + drag.initialH - MIN_BLUR_H;
          nextY = Math.min(maxTop, Math.max(0, drag.initialY + dy));
          nextH = drag.initialY + drag.initialH - nextY;
        }
        if (dir.includes('s')) {
          nextH = Math.min(1 - drag.initialY, Math.max(MIN_BLUR_H, drag.initialH + dy));
        }

        updateBlurBox({ x: nextX, y: nextY, width: nextW, height: nextH });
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

  const filteredCues = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    return cues.filter((cue) => {
      const cueIssues = issuesByCueId.get(cue.id);
      if (qaFilter === 'issues' && (!cueIssues || cueIssues.length === 0)) {
        return false;
      }
      if (
        qaFilter === 'errors' &&
        (!cueIssues || !cueIssues.some((i) => i.severity === 'error'))
      ) {
        return false;
      }
      if (qaFilter === 'untranslated' && cue.vi && cue.vi.trim().length > 0) {
        return false;
      }
      if (query.length === 0) return true;
      return (
        String(cue.id).includes(query) ||
        cue.zh.toLowerCase().includes(query) ||
        (cue.vi ?? '').toLowerCase().includes(query)
      );
    });
  }, [cues, deferredSearch, qaFilter, issuesByCueId]);

  const handleSeekMs = (ms: number) => {
    const el = videoRef.current;
    setCurrentTimeMs(ms);
    if (el && Number.isFinite(el.duration)) {
      el.currentTime = Math.min(el.duration, Math.max(0, ms / 1000));
    }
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

  const handleJumpCue = (direction: -1 | 1) => {
    if (cues.length === 0) return;
    const currentIdx = focusedCue
      ? cues.findIndex((c) => c.id === focusedCue.id)
      : 0;
    const nextIdx = Math.min(cues.length - 1, Math.max(0, currentIdx + direction));
    const target = cues[nextIdx];
    if (target) {
      setSelectedCueId(target.id);
      handleSeekMs(target.startMs);
    }
  };

  const handleSelectVideoFile = (file: File | null) => {
    if (!file) return;
    setLocalVideoFile(file);
    onSelectLocalVideo(file);
    setCurrentTimeMs(0);
    setPlaying(false);
    setPlaybackError(null);
  };

  const handleExportStyledAss = () => {
    const content = generateStyledAss(
      cues,
      style,
      outputDims.width,
      outputDims.height,
      project.title,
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
    a.download = `${project.title.replace(/[^\w\-. ]+/g, '_').trim() || 'subtitle'}-styled.ass`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
      {/* Upper 3-Column Resizable NLE Workspace — strictly locked inside remaining viewport height */}
      <div
        ref={workspaceRowRef}
        className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row gap-2.5 lg:gap-0 p-2.5 max-w-[1680px] w-full mx-auto"
      >
        {/* LEFT COLUMN (resizable): Bilingual Script + Glossary & Pronouns */}
        <section
          style={{ ['--left-pct' as string]: `${leftPct}%` }}
          className="lg:w-[var(--left-pct)] lg:shrink-0 min-h-0 overflow-hidden rounded-xl bg-surface-low border border-outline-variant/60 p-2.5 flex flex-col gap-2"
        >
          {/* Top Switcher & AI Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-surface-container">
              <button
                type="button"
                onClick={() => setLeftTab('script')}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  leftTab === 'script'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Kịch bản song ngữ ({cues.length})
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('glossary')}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  leftTab === 'glossary'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Từ điển &amp; Xưng hô ({project.glossary.length})
              </button>
            </div>

            {leftTab === 'script' ? (
              <div className="flex items-center gap-1.5">
                <Select
                  value={project.preset}
                  onValueChange={(value) => {
                    if (value) onChangePreset(value as TranslationPresetId);
                  }}
                >
                  <SelectTrigger className="h-7 w-[156px] rounded-full border-0 bg-surface-high text-[11px] font-semibold text-on-surface px-2.5">
                    <SelectValue>
                      {TRANSLATION_PRESET_LABELS[project.preset]}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      Object.entries(TRANSLATION_PRESET_LABELS) as Array<
                        [TranslationPresetId, string]
                      >
                    ).map(([id, label]) => (
                      <SelectItem key={id} value={id}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <button
                  type="button"
                  disabled={startingTranslation || isTranslating}
                  onClick={onStartTranslation}
                  className="inline-flex items-center gap-1 rounded-full bg-primary-container text-on-primary-container px-3 py-1 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isTranslating ? 'Đang dịch...' : 'Dịch AI'}
                </button>
              </div>
            ) : null}
          </div>

          {leftTab === 'glossary' ? (
            <div className="flex-1 overflow-y-auto pr-1">
              <GlossaryPanel
                key={`${project._id}-${project.glossary.length}-${project.pronounRules.length}`}
                glossary={project.glossary}
                pronounRules={project.pronounRules}
                extracting={extractingGlossary}
                saving={savingGlossary}
                onExtract={onExtractGlossary}
                onSave={onSaveGlossary}
              />
            </div>
          ) : (
            <>
              {/* Search & Filter Row */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative flex-1 min-w-[130px]">
                  <Search className="pointer-events-none h-3 w-3 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Tìm #id, ZH, VI..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-full bg-surface-container pl-7 pr-2.5 py-1 text-[11px] text-on-surface placeholder:text-on-surface-variant/60 border-0 focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <button
                  type="button"
                  disabled={savingCues || isTranslating}
                  onClick={onAutoSplitLongCues}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-1 text-[10px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-50 cursor-pointer"
                  title="Tự động tách các đoạn sub dài quá 16 chữ Hán"
                >
                  <Scissors className="h-3 w-3 text-primary" />
                  Tách dài
                </button>

                <button
                  type="button"
                  disabled={savingCues || isTranslating}
                  onClick={() => {
                    const { cues: cleaned, changedIds } =
                      cleanCuesTrailingPunctuation(cues);
                    if (changedIds.length === 0) {
                      onNotify('Không có dòng nào thừa dấu , hoặc . ở cuối.');
                      return;
                    }
                    onReplaceCues(cleaned, changedIds);
                    onNotify(
                      `Đã bỏ dấu , / . cuối ở ${changedIds.length} dòng. Bấm "Lưu" để lưu lên server.`,
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-1 text-[10px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-50 cursor-pointer"
                  title="Xóa dấu phẩy (,) và dấu chấm đơn (.) thừa ở cuối mỗi dòng phụ đề"
                >
                  <Eraser className="h-3 w-3 text-sky-accent" />
                  Bỏ , . cuối
                </button>

                <button
                  type="button"
                  onClick={() => setAutoFollowPlayback((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                    autoFollowPlayback
                      ? 'bg-primary-container text-primary border border-primary/40'
                      : 'bg-surface-container text-on-surface-variant hover:text-on-surface border border-transparent'
                  }`}
                  title="Tự động focus và cuộn theo dòng phụ đề khi video đang phát"
                >
                  <LocateFixed className="h-3 w-3" />
                  Theo video
                </button>

                {(
                  [
                    ['all', 'Tất cả'],
                    ['issues', `QA (${qaCounts.total})`],
                    ['errors', `Lỗi (${qaCounts.errors})`],
                    ['untranslated', 'Trống'],
                  ] as Array<[QaFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setQaFilter(key)}
                    className={`rounded-full px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                      qaFilter === key
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Scrollable Click-to-Edit Inline Subtitle List */}
              <div
                ref={cueListRef}
                className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1"
              >
                {filteredCues.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-outline-variant p-8 text-center text-xs text-on-surface-variant">
                    Không có dòng phụ đề nào khớp bộ lọc.
                  </div>
                ) : (
                  filteredCues.map((cue) => {
                    const isPlayingHere = playing && activePlaybackCueId === cue.id;
                    const isSelected = focusedCue?.id === cue.id;
                    const cueIssues = issuesByCueId.get(cue.id) ?? [];
                    const hasError = cueIssues.some((i) => i.severity === 'error');
                    const hasWarning = cueIssues.some((i) => i.severity === 'warning');

                    return (
                      <div
                        key={cue.id}
                        data-cue-id={cue.id}
                        onClick={() => {
                          setSelectedCueId(cue.id);
                          handleSeekMs(cue.startMs);
                        }}
                        className={`subtitle-row-cv rounded-xl px-2.5 py-2 transition-colors border space-y-1 cursor-pointer ${
                          isPlayingHere
                            ? 'bg-primary-container/25 border-primary/80 ring-1 ring-primary/30'
                            : isSelected
                              ? 'bg-surface-high border-primary/60'
                              : hasError
                                ? 'bg-coral-container/20 border-coral/35 hover:bg-coral-container/30'
                                : hasWarning
                                  ? 'bg-warning/5 border-warning/30 hover:bg-surface-high'
                                  : 'bg-surface-container border-transparent hover:bg-surface-high'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span
                              className={`font-mono text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full ${
                                isSelected
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-surface-highest text-on-surface-variant'
                              }`}
                            >
                              #{cue.id}
                            </span>
                            <span className="font-mono text-[10px] text-on-surface-variant tabular-nums">
                              {msToSrtTime(cue.startMs).slice(3, 11)} →{' '}
                              {msToSrtTime(cue.endMs).slice(3, 11)}
                            </span>
                            {cueIssues.map((issue, idx) => (
                              <span
                                key={`${issue.code}-${idx}`}
                                title={issue.message}
                                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                                  issue.severity === 'error'
                                    ? 'bg-coral-container text-on-coral-container'
                                    : 'bg-warning/20 text-warning'
                                }`}
                              >
                                <AlertTriangle className="h-2.5 w-2.5" />
                                {RULE_SHORT_LABELS[issue.code]}
                              </span>
                            ))}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Dịch lại dòng ${cue.id}`}
                              title="AI viết lại dòng này"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCueId(cue.id);
                                onRequestRewrite(cue);
                              }}
                              className="h-6 rounded-full bg-surface-container px-2 text-[10px] font-semibold text-on-surface hover:bg-surface-highest inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className="h-2.5 w-2.5 text-primary" />
                              Dịch lại
                            </button>

                            <button
                              type="button"
                              aria-label={`Phát từ dòng ${cue.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCueId(cue.id);
                                handleSeekMs(cue.startMs);
                                if (videoRef.current && videoUrl) {
                                  void videoRef.current.play().catch(() => {});
                                }
                              }}
                              className="h-6 w-6 rounded-full bg-surface-container text-on-surface-variant hover:text-primary inline-flex items-center justify-center cursor-pointer"
                            >
                              <Volume2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {/* Directly Editable Vietnamese Subtitle */}
                        <textarea
                          rows={Math.max(1, (cue.vi ?? '').split('\n').length)}
                          value={cue.vi ?? ''}
                          placeholder="Nhấp để nhập bản dịch tiếng Việt..."
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCueId(cue.id);
                            handleSeekMs(cue.startMs);
                          }}
                          onFocus={() => {
                            setSelectedCueId(cue.id);
                          }}
                          onChange={(e) => {
                            onChangeVi(cue.id, e.target.value);
                            e.currentTarget.style.height = 'auto';
                            e.currentTarget.style.height = `${Math.max(28, e.currentTarget.scrollHeight)}px`;
                          }}
                          className={`w-full resize-none overflow-hidden rounded-lg px-2 py-1 text-[13px] leading-snug text-on-surface placeholder:text-on-surface-variant/50 transition-colors focus:outline-none ${
                            isSelected
                              ? 'bg-surface-lowest border border-outline-variant focus:border-primary/70'
                              : 'bg-transparent border border-transparent hover:bg-surface-lowest/60 focus:bg-surface-lowest focus:border-primary/70'
                          }`}
                        />

                        {/* Source Chinese Line */}
                        <p className="text-[11px] text-on-surface-variant leading-snug break-words px-0.5">
                          {cue.zh}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </section>

        {/* RESIZABLE SPLIT HANDLE (between Script and Video Stage) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Kéo để điều chỉnh độ rộng giữa cột phụ đề và khung video"
          title="Kéo để thay đổi kích thước (double-click đặt lại mặc định)"
          onPointerDown={(e) => {
            e.preventDefault();
            splitDragRef.current = { startX: e.clientX, startPct: leftPct };
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
          }}
          onDoubleClick={() => setLeftPct(DEFAULT_LEFT_PCT)}
          className="hidden lg:flex w-2.5 shrink-0 items-center justify-center cursor-col-resize group select-none"
        >
          <div className="w-1 h-12 rounded-full bg-outline-variant/70 group-hover:bg-primary group-hover:h-20 transition-all" />
        </div>

        {/* CENTER COLUMN (Video Stage + Theater Preview Mode) */}
        <main
          className={
            theaterMode
              ? 'fixed inset-0 z-50 bg-black/95 backdrop-blur-sm p-4 sm:p-6 flex flex-col justify-between gap-3'
              : 'flex-1 min-w-0 lg:min-w-[260px] min-h-0 overflow-hidden rounded-xl bg-surface-low border border-outline-variant/60 p-2.5 flex flex-col justify-between gap-2'
          }
        >
          {/* Top Stage Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            {theaterMode ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-heading text-sm font-bold text-on-surface truncate">
                  {project.title}
                </span>
                <span className="rounded-full bg-surface-high px-2 py-0.5 font-mono text-[10px] text-primary shrink-0">
                  {outputDims.width}×{outputDims.height} ({videoEdit.aspectRatio})
                </span>
                <span className="hidden sm:inline text-[11px] text-on-surface-variant">
                  Xem trước sạch (đã ẩn khung chỉnh sửa)
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-0.5 p-1 rounded-full bg-surface-container">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateVideoEdit({ aspectRatio: opt.value })}
                    className={`px-2.5 py-1 rounded-full font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                      videoEdit.aspectRatio === opt.value
                        ? 'bg-surface-highest text-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              {!theaterMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowSafeZone((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      showSafeZone
                        ? 'bg-sky-accent/20 text-sky-accent ring-1 ring-sky-accent/50'
                        : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5 text-sky-accent" />
                    Safe Zone
                  </button>

                  <button
                    type="button"
                    disabled={!activeVideoFile}
                    onClick={() => setOcrOpen(true)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-high px-2.5 py-1 text-[11px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ScanText className="h-3.5 w-3.5" />
                    OCR
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={() => setTheaterMode((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  theaterMode
                    ? 'bg-primary text-primary-foreground hover:opacity-90'
                    : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                }`}
                title={theaterMode ? 'Thu nhỏ về Studio (Esc)' : 'Phóng to xem trước thành quả'}
              >
                {theaterMode ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    Thu nhỏ (Esc)
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5 text-primary" />
                    Xem lớn
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Video Frame Stage */}
          <div className="flex-1 min-h-0 overflow-hidden rounded-xl bg-surface-lowest border border-outline-variant/60 p-2 flex flex-col items-center justify-center gap-1.5">
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => handleSelectVideoFile(e.target.files?.[0] ?? null)}
            />

            <div
              ref={stageRef}
              className={`relative flex select-none items-center justify-center overflow-hidden rounded-lg bg-black ${STAGE_ASPECT_CLASS[videoEdit.aspectRatio]}`}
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
                      'Trình duyệt không đọc được nguồn video. Hãy thử chọn lại MP4 (H.264/AAC).',
                    );
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="flex flex-col items-center gap-2.5 px-4 text-center text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                >
                  <div className="h-12 w-12 rounded-full bg-surface-high flex items-center justify-center text-primary">
                    <Video className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-on-surface">
                      Chọn video cục bộ (.MP4)
                    </p>
                    <p className="text-[11px] max-w-[200px]">
                      Phát trực tiếp qua URL.createObjectURL — không tải lên máy chủ.
                    </p>
                  </div>
                </button>
              )}

              {/* Optional TikTok/Shorts Safe Zone Guide Overlay (hidden in Theater Mode) */}
              {showSafeZone && !theaterMode ? (
                <div className="pointer-events-none absolute inset-0 z-25">
                  <div className="absolute inset-x-[6%] top-[10%] bottom-[22%] rounded border border-dashed border-sky-accent/80 bg-sky-accent/5" />
                  <span className="absolute left-[7%] top-[10.5%] rounded bg-sky-accent/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-on-sky-accent">
                    SAFE ZONE
                  </span>
                </div>
              ) : null}

              {/* Default Bottom 20% Cover Box (clean look without handles in Theater Mode) */}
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
                          backgroundColor: 'rgba(12,14,18,0.35)',
                        }),
                  }}
                  onPointerDown={
                    theaterMode
                      ? undefined
                      : (e) => {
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
                        }
                  }
                  className={
                    theaterMode
                      ? 'pointer-events-none absolute z-10'
                      : 'absolute z-10 cursor-move rounded border border-dashed border-sky-accent/90'
                  }
                >
                  {!theaterMode ? (
                    <>
                      <span className="pointer-events-none absolute top-1 left-1 rounded bg-sky-accent px-1.5 py-0.5 font-mono text-[9px] font-semibold text-on-sky-accent">
                        {blurBox.mode === 'solid'
                          ? 'Solid'
                          : `Blur ${blurBox.blurStrength}px`}
                      </span>
                      {BLUR_RESIZE_HANDLES.map((handle) => (
                        <div
                          key={handle.mode}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            dragStateRef.current = {
                              mode: handle.mode,
                              startX: e.clientX,
                              startY: e.clientY,
                              initialX: blurBox.x,
                              initialY: blurBox.y,
                              initialW: blurBox.width,
                              initialH: blurBox.height,
                            };
                          }}
                          className={`absolute z-10 ${handle.className}`}
                          title={handle.label}
                        />
                      ))}
                    </>
                  ) : null}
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

              {/* Draggable Subtitle Position Handle (hidden in Theater Mode) */}
              {!theaterMode ? (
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
                  className="absolute z-30 flex -translate-x-1/2 -translate-y-1/2 cursor-grab items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white/90 opacity-0 ring-1 ring-white/40 transition-opacity hover:opacity-100 active:cursor-grabbing"
                  title="Kéo để di chuyển vị trí phụ đề"
                >
                  <Move className="h-2.5 w-2.5" />
                  Kéo sub
                </button>
              ) : null}
            </div>

            {activeVideoFile && !theaterMode ? (
              <div className="flex items-center justify-between w-full px-1 text-[11px] text-on-surface-variant">
                <span className="truncate max-w-[65%]">
                  {activeVideoFile.name} · {outputDims.width}×{outputDims.height}
                </span>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="text-primary font-semibold hover:underline cursor-pointer shrink-0"
                >
                  Đổi video
                </button>
              </div>
            ) : null}

            {playbackError ? (
              <p className="text-[11px] text-coral text-center px-2">
                {playbackError}
              </p>
            ) : null}
          </div>

          {/* Transport Bar */}
          <div className="rounded-xl bg-surface-container px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Lùi về dòng trước"
                onClick={() => handleJumpCue(-1)}
                className="h-8 w-8 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest inline-flex items-center justify-center cursor-pointer"
              >
                <SkipBack className="h-4 w-4" />
              </button>

              <button
                type="button"
                aria-label={playing ? 'Tạm dừng' : 'Phát'}
                disabled={!videoUrl}
                onClick={() => void handleTogglePlay()}
                className="h-9 w-9 rounded-full bg-primary text-primary-foreground inline-flex items-center justify-center hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {playing ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                aria-label="Sang dòng kế"
                onClick={() => handleJumpCue(1)}
                className="h-8 w-8 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest inline-flex items-center justify-center cursor-pointer"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            {theaterMode && videoMeta.durationMs > 0 ? (
              <input
                type="range"
                min={0}
                max={videoMeta.durationMs}
                step={50}
                value={Math.min(currentTimeMs, videoMeta.durationMs)}
                onChange={(e) => handleSeekMs(Number(e.target.value))}
                aria-label="Tua thời gian video"
                className="flex-1 mx-2 accent-primary cursor-pointer"
              />
            ) : null}

            <span className="font-mono text-xs text-on-surface tabular-nums shrink-0">
              {msToSrtTime(currentTimeMs).replace(',', '.')} /{' '}
              {msToSrtTime(videoMeta.durationMs).replace(',', '.')}
            </span>
          </div>
        </main>

        {/* RIGHT COLUMN (Inspector) */}
        <aside className="lg:w-[290px] xl:w-[310px] shrink-0 lg:ml-2.5 min-h-0 overflow-hidden rounded-xl bg-surface-low border border-outline-variant/60 p-2.5 flex flex-col gap-2">
          {/* 4-Tab Header */}
          <div
            role="tablist"
            aria-label="Công cụ chuyên sâu"
            className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-surface-container"
          >
            {(
              [
                ['preset', 'Preset', Sparkles],
                ['blur', 'Che sub', Blend],
                ['style', 'Kiểu chữ', Type],
                ['voice', 'Lồng tiếng', Mic],
              ] as Array<[InspectorTab, string, typeof Sparkles]>
            ).map(([key, label, Icon]) => {
              const active = inspectorTab === key;
              return (
                <button
                  key={key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setInspectorTab(key)}
                  className={`flex flex-col items-center gap-1 py-1.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-surface-highest text-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Undo/Redo mini bar */}
          <div className="flex items-center justify-between text-[11px] text-on-surface-variant px-0.5">
            <span className="font-mono">Ctrl+Z / Ctrl+Y</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Hoàn tác style"
                onClick={() => {
                  useEditorStyleStore.temporal.getState().undo();
                  useEditorStyleStore.getState().markDirty();
                }}
                className="h-6 w-6 rounded hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Làm lại style"
                onClick={() => {
                  useEditorStyleStore.temporal.getState().redo();
                  useEditorStyleStore.getState().markDirty();
                }}
                className="h-6 w-6 rounded hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Khôi phục style mặc định"
                onClick={resetStyle}
                className="h-6 w-6 rounded hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Inspector Content */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-3 pb-2">
            {inspectorTab === 'preset' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-heading text-sm font-bold text-on-surface">
                    Preset 1-Click
                  </h3>
                  <span className="text-xs font-semibold text-primary">
                    {STYLE_PRESETS.length} mẫu
                  </span>
                </div>
                <div className="space-y-1.5">
                  {STYLE_PRESETS.map((preset) => {
                    const active = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setPreset(preset.id)}
                        className={`w-full rounded-xl px-3 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary-container text-on-primary-container border border-primary/40'
                            : 'bg-surface-container text-on-surface hover:bg-surface-high border border-transparent'
                        }`}
                      >
                        <span className="text-xs font-semibold truncate">
                          {preset.label}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold shrink-0 ml-2 ${
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {preset.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {inspectorTab === 'blur' ? (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-heading text-sm font-bold text-on-surface">
                    Che sub gốc
                  </h3>
                  <button
                    type="button"
                    onClick={() => updateBlurBox({ enabled: !blurBox.enabled })}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      blurBox.enabled
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-high text-on-surface-variant'
                    }`}
                  >
                    {blurBox.enabled ? (
                      <>
                        <Eye className="h-3 w-3" /> Đang bật
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3 w-3" /> Đang tắt
                      </>
                    )}
                  </button>
                </div>

                {blurBox.enabled ? (
                  <>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-surface-container">
                      <button
                        type="button"
                        onClick={() => updateBlurBox({ mode: 'blur' })}
                        className={`py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                          blurBox.mode === 'blur'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        Làm mờ
                      </button>
                      <button
                        type="button"
                        onClick={() => updateBlurBox({ mode: 'solid' })}
                        className={`py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                          blurBox.mode === 'solid'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        Hộp màu
                      </button>
                    </div>

                    {blurBox.mode === 'blur' ? (
                      <label className="block space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-on-surface">Độ mờ Gaussian</span>
                          <span className="font-mono text-primary tabular-nums">
                            {blurBox.blurStrength}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={6}
                          max={40}
                          step={2}
                          value={blurBox.blurStrength}
                          onChange={(e) =>
                            updateBlurBox({ blurStrength: Number(e.target.value) })
                          }
                          className="w-full accent-primary"
                        />
                      </label>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-on-surface-variant">Màu nền che</span>
                          <label className="relative h-7 w-7 rounded-lg overflow-hidden border border-outline-variant cursor-pointer shrink-0">
                            <input
                              type="color"
                              value={blurBox.solidColor}
                              onChange={(e) =>
                                updateBlurBox({ solidColor: e.target.value })
                              }
                              className="absolute -inset-2 h-12 w-12 cursor-pointer border-0 p-0 bg-transparent"
                            />
                          </label>
                        </div>
                        <label className="block space-y-1.5">
                          <div className="flex justify-between">
                            <span className="text-on-surface-variant">Độ đục</span>
                            <span className="font-mono text-primary tabular-nums">
                              {Math.round(blurBox.solidOpacity * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.2}
                            max={1}
                            step={0.05}
                            value={blurBox.solidOpacity}
                            onChange={(e) =>
                              updateBlurBox({ solidOpacity: Number(e.target.value) })
                            }
                            className="w-full accent-primary"
                          />
                        </label>
                      </div>
                    )}

                    <div className="rounded-lg bg-surface-container px-2.5 py-1.5 font-mono text-[10px] text-on-surface-variant tabular-nums">
                      x:{Math.round(blurBox.x * 100)}% · y:{Math.round(blurBox.y * 100)}% · w:
                      {Math.round(blurBox.width * 100)}% · h:
                      {Math.round(blurBox.height * 100)}%
                    </div>
                  </>
                ) : null}

                {/* Trim & Overlay Controls */}
                <div className="border-t border-outline-variant/60 pt-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-on-surface">
                      Cắt đoạn (Trim)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateVideoEdit({ trimStartMs: 0, trimEndMs: null })
                      }
                      className="text-[11px] text-primary hover:underline cursor-pointer"
                    >
                      Đặt lại
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateVideoEdit({
                          trimStartMs: Math.min(
                            currentTimeMs,
                            (videoEdit.trimEndMs ?? videoMeta.durationMs) - 500,
                          ),
                        })
                      }
                      className="rounded-lg bg-surface-high py-1.5 font-mono text-[11px] text-on-surface hover:bg-surface-highest cursor-pointer"
                    >
                      Đầu: {msToSrtTime(videoEdit.trimStartMs).slice(3, 8)}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateVideoEdit({
                          trimEndMs: Math.max(
                            videoEdit.trimStartMs + 500,
                            currentTimeMs,
                          ),
                        })
                      }
                      className="rounded-lg bg-surface-high py-1.5 font-mono text-[11px] text-on-surface hover:bg-surface-highest cursor-pointer"
                    >
                      Cuối:{' '}
                      {msToSrtTime(videoEdit.trimEndMs ?? videoMeta.durationMs).slice(
                        3,
                        8,
                      )}
                    </button>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-on-surface-variant">
                      Tiêu đề ghim trên đầu video
                    </span>
                    <input
                      type="text"
                      placeholder="VD: Tập 12 · Quán nhỏ Thượng Hải"
                      value={overlay.titleText}
                      onChange={(e) => updateOverlay({ titleText: e.target.value })}
                      className="w-full rounded-lg bg-surface-high px-2.5 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant/60 border-0 focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </label>

                  <div className="space-y-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-surface-high py-1.5 px-2 text-[11px] font-semibold text-on-surface hover:bg-surface-highest cursor-pointer truncate"
                      >
                        <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {logoFile ? logoFile.name : 'Chèn Logo / Watermark'}
                        </span>
                      </button>
                      {logoFile ? (
                        <button
                          type="button"
                          onClick={() => setLogoFile(null)}
                          className="rounded-lg bg-surface-container px-2 py-1.5 text-[11px] text-coral hover:bg-surface-high cursor-pointer"
                        >
                          Xóa
                        </button>
                      ) : null}
                    </div>
                    {logoFile ? (
                      <label className="block space-y-1">
                        <div className="flex justify-between text-on-surface-variant">
                          <span>Cỡ logo</span>
                          <span className="font-mono text-primary">
                            {Math.round(overlay.logoScale * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={0.3}
                          step={0.01}
                          value={overlay.logoScale}
                          onChange={(e) =>
                            updateOverlay({ logoScale: Number(e.target.value) })
                          }
                          className="w-full accent-primary"
                        />
                      </label>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {inspectorTab === 'style' ? (
              <div className="space-y-3.5 text-xs">
                <h3 className="font-heading text-sm font-bold text-on-surface">
                  Kiểu chữ &amp; Hiệu ứng
                </h3>

                <label className="block space-y-1">
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Cỡ chữ</span>
                    <span className="font-mono text-primary tabular-nums">
                      {(style.fontSizeRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.025}
                    max={0.09}
                    step={0.002}
                    value={style.fontSizeRatio}
                    onChange={(e) =>
                      updateStyle({ fontSizeRatio: Number(e.target.value) })
                    }
                    className="w-full accent-primary"
                  />
                </label>

                <div className="grid grid-cols-4 gap-2 text-center">
                  {(
                    [
                      ['Màu chữ', style.color, (v: string) => updateStyle({ color: v }), true],
                      ['Viền', style.strokeColor, (v: string) => updateStyle({ strokeColor: v }), true],
                      ['Bóng', style.shadowColor, (v: string) => updateStyle({ shadowColor: v }), true],
                      ['Màu hộp', style.backgroundColor, (v: string) => updateStyle({ backgroundColor: v }), style.backgroundEnabled],
                    ] as Array<[string, string, (v: string) => void, boolean]>
                  ).map(([label, value, onChange, enabled]) => (
                    <label
                      key={label}
                      className={`flex flex-col items-center gap-1.5 cursor-pointer ${
                        enabled ? '' : 'opacity-45'
                      }`}
                      title={
                        enabled
                          ? `Chọn ${label.toLowerCase()} (${value})`
                          : 'Bật "Hộp nền chữ" để áp dụng màu hộp'
                      }
                    >
                      <span className="text-[10px] font-medium text-on-surface-variant whitespace-nowrap">
                        {label}
                      </span>
                      <span
                        className="relative h-8 w-8 rounded-lg overflow-hidden border border-outline-variant ring-1 ring-white/5 hover:border-primary transition-colors"
                        style={{ backgroundColor: value }}
                      >
                        <input
                          type="color"
                          value={value}
                          onChange={(e) => onChange(e.target.value)}
                          className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                        />
                      </span>
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateStyle({ bold: !style.bold })}
                    className={`rounded-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                      style.bold
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-high text-on-surface'
                    }`}
                  >
                    Chữ đậm
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateStyle({ backgroundEnabled: !style.backgroundEnabled })
                    }
                    className={`rounded-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                      style.backgroundEnabled
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-high text-on-surface'
                    }`}
                  >
                    Hộp nền chữ
                  </button>
                </div>

                {style.backgroundEnabled ? (
                  <div className="space-y-2 rounded-xl bg-surface-container p-2.5">
                    <label className="block space-y-1">
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Độ đục</span>
                        <span className="font-mono text-primary">
                          {Math.round(style.backgroundOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={style.backgroundOpacity}
                        onChange={(e) =>
                          updateStyle({ backgroundOpacity: Number(e.target.value) })
                        }
                        className="w-full accent-primary"
                      />
                    </label>
                  </div>
                ) : (
                  <label className="block space-y-1">
                    <div className="flex justify-between">
                      <span className="text-on-surface-variant">Độ dày viền</span>
                      <span className="font-mono text-primary">
                        {(style.strokeWidthRatio * 1000).toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.012}
                      step={0.001}
                      value={style.strokeWidthRatio}
                      onChange={(e) =>
                        updateStyle({ strokeWidthRatio: Number(e.target.value) })
                      }
                      className="w-full accent-primary"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Vị trí dọc (Y)</span>
                    <span className="font-mono text-primary tabular-nums">
                      {Math.round(style.positionY * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.94}
                    step={0.01}
                    value={style.positionY}
                    onChange={(e) =>
                      updateStyle({ positionY: Number(e.target.value) })
                    }
                    className="w-full accent-primary"
                  />
                </label>

                <div className="space-y-2 border-t border-outline-variant/60 pt-2.5">
                  <span className="block text-on-surface-variant">
                    Hiệu ứng xuất hiện
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['none', 'Tắt'],
                        ['fade', 'Fade'],
                        ['pop', 'Pop-in'],
                        ['karaoke', 'Karaoke'],
                      ] as Array<[SubtitleAnimation, string]>
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => updateStyle({ animation: value })}
                        className={`rounded-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                          (style.animation ?? 'none') === value
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-on-surface-variant">
                      Màu nhấn (*từ khóa*)
                    </span>
                    <label
                      className="relative h-7 w-7 rounded-lg overflow-hidden border border-outline-variant hover:border-primary transition-colors cursor-pointer shrink-0"
                      style={{ backgroundColor: style.highlightColor ?? '#22D3EE' }}
                    >
                      <input
                        type="color"
                        value={style.highlightColor ?? '#22D3EE'}
                        onChange={(e) =>
                          updateStyle({ highlightColor: e.target.value })
                        }
                        className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </div>
            ) : null}

            {inspectorTab === 'voice' ? (
              <div className="space-y-4 text-xs">
                <h3 className="font-heading text-sm font-bold text-on-surface">
                  Lồng tiếng AI &amp; Âm thanh
                </h3>

                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-on-surface">Âm lượng giọng gốc</span>
                    <button
                      type="button"
                      onClick={() => updateVideoEdit({ muted: !videoEdit.muted })}
                      className="inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-0.5 text-[11px] font-semibold cursor-pointer"
                    >
                      {videoEdit.muted ? (
                        <>
                          <VolumeX className="h-3 w-3 text-coral" /> Tắt tiếng
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3 w-3 text-primary" />{' '}
                          {Math.round(videoEdit.volume * 100)}%
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    disabled={videoEdit.muted}
                    value={videoEdit.volume}
                    onChange={(e) =>
                      updateVideoEdit({ volume: Number(e.target.value) })
                    }
                    className="w-full accent-primary"
                  />
                </label>

                <button
                  type="button"
                  disabled={cues.length === 0}
                  onClick={() => setDubbingOpen(true)}
                  className="w-full rounded-full bg-coral py-2.5 px-4 text-xs font-semibold text-[#400010] hover:opacity-90 disabled:opacity-45 cursor-pointer"
                >
                  Tạo giọng đọc AI ({cues.length} dòng)
                </button>

                <p className="text-[11px] text-on-surface-variant leading-relaxed">
                  Sử dụng giọng đọc tiếng Việt miễn phí (Hoài My / Nam Minh Neural)
                  qua Edge-TTS. Bạn có thể tải MP3 về và ghép trong trình xuất video.
                </p>
              </div>
            ) : null}
          </div>

          {/* Quick Export Formats Footer */}
          <div className="pt-2.5 border-t border-outline-variant/60 space-y-2">
            <span className="text-[11px] font-medium text-on-surface-variant">
              Xuất tệp nhanh
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              <a
                href={apiClient.getExportUrl(project._id, 'srt')}
                download
                className="rounded-lg bg-surface-high py-1.5 text-center font-mono text-xs text-on-surface hover:bg-surface-highest transition-colors"
              >
                .SRT
              </a>
              <button
                type="button"
                onClick={handleExportStyledAss}
                disabled={cues.length === 0}
                className="rounded-lg bg-surface-high py-1.5 text-center font-mono text-xs text-on-surface hover:bg-surface-highest disabled:opacity-45 transition-colors cursor-pointer"
                title="Xuất .ASS kèm style & màu hiện tại"
              >
                .ASS
              </button>
              <button
                type="button"
                onClick={() => setDubbingOpen(true)}
                disabled={cues.length === 0}
                className="rounded-lg bg-surface-high py-1.5 text-center font-mono text-xs text-primary hover:bg-surface-highest disabled:opacity-45 transition-colors cursor-pointer"
              >
                MP3
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* BOTTOM FULL-WIDTH TIMELINE DOCK */}
      <WaveformTimeline
        videoElement={videoElement}
        videoUrl={videoUrl}
        cues={cues}
        activeCueId={focusedCue?.id ?? null}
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
            true,
          );
        }}
        onMergeCue={(cueId) => {
          const next = mergeCueWithNext(cues, cueId);
          onReplaceCues(
            next,
            next.map((c) => c.id),
            true,
          );
        }}
        onAddCue={() => {
          const next = addCueAfter(cues, focusedCue?.id ?? null, currentTimeMs);
          onReplaceCues(
            next,
            next.map((c) => c.id),
            true,
          );
          onNotify('Đã thêm một dòng phụ đề mới.');
        }}
        onFixOverlaps={() => {
          const { cues: fixed, fixedCount } = clampOverlapsClient(cues);
          if (fixedCount === 0) {
            onNotify('Không có dòng nào bị chồng mốc thời gian.');
            return;
          }
          onReplaceCues(
            fixed,
            fixed.map((c) => c.id),
          );
          onNotify(`Đã sửa ${fixedCount} đoạn chồng mốc. Nhớ bấm "Lưu" để ghi vào server.`);
        }}
      />

      {/* Dialogs */}
      <VideoBurnInDialog
        open={burnOpen}
        onOpenChange={setBurnOpen}
        videoFile={activeVideoFile}
        logoFile={logoFile}
        videoWidth={videoMeta.width}
        videoHeight={videoMeta.height}
        projectTitle={project.title}
        cues={cues}
        style={style}
        blurBox={blurBox}
        videoEdit={videoEdit}
        overlay={overlay}
      />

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

      <DubbingDialog
        open={dubbingOpen}
        onOpenChange={setDubbingOpen}
        cues={cues}
      />
    </div>
  );
}
