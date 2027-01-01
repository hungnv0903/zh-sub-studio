'use client';

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  AudioLines,
  AudioWaveform,
  Blend,
  BookOpen,
  Bookmark,
  BookmarkPlus,
  Captions,
  ChevronDown,
  ChevronUp,
  Crop,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Image as ImageIcon,
  Loader2,
  LocateFixed,
  Maximize2,
  Mic,
  Minimize2,
  Move,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Replace,
  RotateCcw,
  ScanText,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiClient } from '@/lib/api-client';
import {
  deleteChannelTemplate,
  listChannelTemplates,
  saveChannelTemplate,
  type ChannelTemplateRecord,
} from '@/lib/channel-template-store';
import {
  cleanSubtitleForDubbing,
  composeMasterDubbingWav,
  computeCueDubbingPlan,
  computeDuckedIntervals,
  computeDubbingCueHash,
  getDubbingBaseSpeedMultiplier,
  isMatchingDubbingProvider,
  isTimeInDuckedIntervals,
  MAX_AUTO_FIT_SPEED,
  synthesizeSingleCueDubbing,
} from '@/lib/dubbing-engine';
import { useDubbingManagerStore } from '@/lib/dubbing-manager';
import { useEditorStyleStore } from '@/lib/editor-store';
import { useExportManagerStore } from '@/lib/export-manager';
import { useStudioHistoryStore } from '@/lib/studio-history';
import {
  deleteDubbingCacheForProject,
  loadDubbingCacheForProject,
  saveDubbingCacheForProject,
  type StoredDubbingClip,
} from '@/lib/local-media-store';
import {
  DUBBING_VOICE_PRESETS,
  STYLE_PRESETS,
  VIDEO_COLOR_PRESETS,
  buildVideoCssFilter,
  drawSubtitleOnCanvas,
  generateStyledAss,
  hexToRgba,
  resolveOutputDimensions,
  type AspectRatioPreset,
  type DubbingAudioMode,
  type SubtitleAnimation,
} from '@/lib/subtitle-style';
import {
  addCueAfter,
  clampOverlapsClient,
  cleanCuesTrailingPunctuation,
  countMatchesInCues,
  findActiveCue,
  mergeCueWithNext,
  msToSrtTime,
  replaceInCues,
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
  type TargetLanguage,
  type TranslationPresetId,
  type YoutubeMetadata,
} from '@/lib/types';
import { GlossaryPanel } from './glossary-panel';
import { HardsubOcrDialog } from './hardsub-ocr-dialog';
import { RangeAsrDialog } from './range-asr-dialog';
import { VideoBurnInDialog } from './video-burn-in-dialog';
import { WaveformTimeline } from './waveform-timeline';

interface StudioNleWorkspaceProps {
  project: ProjectDetail;
  externalVideoFile: File | null;
  groqApiKey?: string;
  geminiApiKey?: string;
  isTranslating: boolean;
  startingTranslation: boolean;
  savingCues: boolean;
  resegmentingCues?: boolean;
  extractingGlossary: boolean;
  savingGlossary: boolean;
  issuesByCueId: Map<number, LintIssue[]>;
  qaCounts: { errors: number; warnings: number; total: number };
  burnTriggerSeq: number;
  onSelectLocalVideo: (file: File) => void;
  onChangePreset: (preset: TranslationPresetId) => void;
  onChangeTargetLanguage?: (targetLanguage: TargetLanguage) => void;
  onStartTranslation: () => void;
  onSmartResegment?: () => void;
  onAutoSplitLongCues: () => void;
  onChangeVi: (cueId: number, value: string) => void;
  onToggleCueDisabled: (cueId: number) => void;
  onReplaceCues: (
    nextCues: SubtitleCue[],
    changedCueIds?: number[],
    forceFullReplace?: boolean,
    historyLabel?: string,
  ) => void;
  onRestoreCuesFromHistory: (cues: SubtitleCue[]) => void;
  onRequestRewrite: (cue: SubtitleCue) => void;
  onExtractGlossary: () => Promise<void>;
  onSaveGlossary: (
    glossary: GlossaryEntry[],
    pronounRules: PronounRule[],
  ) => Promise<void>;
  onYoutubeMetadataChange?: (metadata: YoutubeMetadata) => void;
  onNotify: (message: string) => void;
}

const SPLIT_RATIO_KEY = 'busub:split-left-ratio:v1';
const DEFAULT_LEFT_PCT = 40;
const MIN_LEFT_PCT = 26;
const MAX_LEFT_PCT = 54;
const DEFAULT_MOBILE_VIDEO_DVH = 42;
const MIN_MOBILE_VIDEO_DVH = 26;
const MAX_MOBILE_VIDEO_DVH = 62;

type LeftPanelTab = 'script' | 'glossary';
type InspectorTab = 'preset' | 'blur' | 'style' | 'effects' | 'voice';
type MobileStudioTab = LeftPanelTab | InspectorTab;

const MOBILE_STUDIO_TABS: Array<{
  id: MobileStudioTab;
  label: string;
  title: string;
  icon: typeof Sparkles;
}> = [
  { id: 'script', label: 'Sub', title: 'Kịch bản song ngữ', icon: Captions },
  { id: 'glossary', label: 'Từ điển', title: 'Từ điển & Xưng hô', icon: BookOpen },
  { id: 'preset', label: 'Preset', title: 'Preset & Mẫu kênh', icon: Sparkles },
  { id: 'blur', label: 'Che sub', title: 'Che sub gốc (Blur/Solid)', icon: Blend },
  { id: 'style', label: 'Chữ', title: 'Kiểu chữ phụ đề', icon: Type },
  { id: 'effects', label: 'Hiệu ứng', title: 'Hiệu ứng & Cắt ghép', icon: Palette },
  { id: 'voice', label: 'Giọng', title: 'Lồng tiếng AI', icon: Mic },
];

type QaFilter = 'all' | 'issues' | 'errors' | 'untranslated' | 'disabled';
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
  // 4 edges (wide hit area for effortless touch & mouse dragging)
  {
    mode: 'blur-resize-n',
    className: 'left-2 right-2 -top-1.5 h-3 lg:-top-1 lg:h-2 cursor-ns-resize touch-none',
    label: 'Kéo cạnh trên',
  },
  {
    mode: 'blur-resize-s',
    className: 'left-2 right-2 -bottom-1.5 h-3 lg:-bottom-1 lg:h-2 cursor-ns-resize touch-none',
    label: 'Kéo cạnh dưới',
  },
  {
    mode: 'blur-resize-w',
    className: 'top-2 bottom-2 -left-1.5 w-3 lg:-left-1 lg:w-2 cursor-ew-resize touch-none',
    label: 'Kéo cạnh trái',
  },
  {
    mode: 'blur-resize-e',
    className: 'top-2 bottom-2 -right-1.5 w-3 lg:-right-1 lg:w-2 cursor-ew-resize touch-none',
    label: 'Kéo cạnh phải',
  },
  // 4 corners (visible sleek sky-blue dots, slightly larger on touch screens)
  {
    mode: 'blur-resize-nw',
    className: '-left-2 -top-2 h-4 w-4 lg:-left-1.5 lg:-top-1.5 lg:h-3 lg:w-3 rounded-full bg-sky-accent border border-white/90 cursor-nwse-resize shadow touch-none',
    label: 'Kéo góc trên trái',
  },
  {
    mode: 'blur-resize-ne',
    className: '-right-2 -top-2 h-4 w-4 lg:-right-1.5 lg:-top-1.5 lg:h-3 lg:w-3 rounded-full bg-sky-accent border border-white/90 cursor-nesw-resize shadow touch-none',
    label: 'Kéo góc trên phải',
  },
  {
    mode: 'blur-resize-sw',
    className: '-left-2 -bottom-2 h-4 w-4 lg:-left-1.5 lg:-bottom-1.5 lg:h-3 lg:w-3 rounded-full bg-sky-accent border border-white/90 cursor-nesw-resize shadow touch-none',
    label: 'Kéo góc dưới trái',
  },
  {
    mode: 'blur-resize-se',
    className: '-right-2 -bottom-2 h-4 w-4 lg:-right-1.5 lg:-bottom-1.5 lg:h-3 lg:w-3 rounded-full bg-sky-accent border border-white/90 cursor-nwse-resize shadow touch-none',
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
  groqApiKey,
  geminiApiKey,
  isTranslating,
  startingTranslation,
  savingCues,
  resegmentingCues = false,
  extractingGlossary,
  savingGlossary,
  issuesByCueId,
  qaCounts,
  burnTriggerSeq,
  onSelectLocalVideo,
  onChangePreset,
  onChangeTargetLanguage,
  onStartTranslation,
  onSmartResegment,
  onAutoSplitLongCues,
  onChangeVi,
  onToggleCueDisabled,
  onReplaceCues,
  onRestoreCuesFromHistory,
  onRequestRewrite,
  onExtractGlossary,
  onSaveGlossary,
  onYoutubeMetadataChange,
  onNotify,
}: StudioNleWorkspaceProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dubAudioRef = useRef<HTMLAudioElement | null>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgBlurCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const cueListRef = useRef<HTMLDivElement | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<{ startX: number; startPct: number } | null>(null);
  const mobileSplitDragRef = useRef<{ startY: number; startDvh: number } | null>(null);

  const [leftTab, setLeftTab] = useState<LeftPanelTab>('script');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('preset');
  const [mobileTab, setMobileTab] = useState<MobileStudioTab>('script');
  const [mobileTimelineOpen, setMobileTimelineOpen] = useState(false);
  const [mobileVideoDvh, setMobileVideoDvh] = useState(DEFAULT_MOBILE_VIDEO_DVH);

  const handleSelectMobileTab = (tab: MobileStudioTab) => {
    setMobileTab(tab);
    if (tab === 'script' || tab === 'glossary') {
      setLeftTab(tab);
    } else {
      setInspectorTab(tab);
    }
  };
  const [qaFilter, setQaFilter] = useState<QaFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [showReplaceBar, setShowReplaceBar] = useState(false);
  const [replaceQuery, setReplaceQuery] = useState('');
  const [replaceCaseSensitive, setReplaceCaseSensitive] = useState(false);
  const [lastReplaceUndo, setLastReplaceUndo] = useState<{
    prevCues: SubtitleCue[];
    changedIds: number[];
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{
    vertical: boolean;
    horizontal: boolean;
  }>({ vertical: false, horizontal: false });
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
  const [segmentPlayCueId, setSegmentPlayCueId] = useState<number | null>(null);
  const segmentPlayRef = useRef<{ cueId: number; endMs: number } | null>(null);
  const [selectedCueId, setSelectedCueId] = useState<number | null>(
    project.cues[0]?.id ?? null,
  );

  const clearSegmentPlay = useCallback(() => {
    segmentPlayRef.current = null;
    setSegmentPlayCueId(null);
  }, []);

  const [burnOpen, setBurnOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [rangeAsrOpen, setRangeAsrOpen] = useState(false);
  const [rangeAsrKey, setRangeAsrKey] = useState(0);

  // Client-side AI Dubbing state (generation runs globally via useDubbingManagerStore, cached in IndexedDB per project)
  const [dubClips, setDubClips] = useState<Record<number, StoredDubbingClip>>({});
  const [dubMasterBlob, setDubMasterBlob] = useState<Blob | null>(null);
  const [dubMasterUrl, setDubMasterUrl] = useState<string | null>(null);
  const [dubRecomposing, setDubRecomposing] = useState(false);
  const lastComposedParamsRef = useRef<string | null>(null);
  const [dubError, setDubError] = useState<string | null>(null);
  const [regeneratingCueId, setRegeneratingCueId] = useState<number | null>(null);

  const dubbingJob = useDubbingManagerStore(
    (s) => s.jobsByProject[project._id],
  );
  const dubCompletedSeq = useDubbingManagerStore(
    (s) => s.completedSeqByProject[project._id] ?? 0,
  );
  const startDubbingJob = useDubbingManagerStore((s) => s.startDubbingJob);
  const cancelDubbingJob = useDubbingManagerStore((s) => s.cancelDubbingJob);
  const clearDubbingJob = useDubbingManagerStore((s) => s.clearProjectJob);
  const clearDubbingJobError = useDubbingManagerStore((s) => s.clearJobError);

  const dubGenerating = dubbingJob?.status === 'running';
  const dubProgress = {
    done: dubbingJob?.done ?? 0,
    total: dubbingJob?.total ?? 0,
  };
  const effectiveDubError = dubError ?? dubbingJob?.error ?? null;

  // Channel Brand Kit templates (stored client-side in IndexedDB including Logo file)
  const [channelTemplates, setChannelTemplates] = useState<ChannelTemplateRecord[]>([]);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateNameDraft, setTemplateNameDraft] = useState('');

  useEffect(() => {
    let cancelled = false;
    void listChannelTemplates().then((items) => {
      if (!cancelled) setChannelTemplates(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveChannelTemplate = async () => {
    const clean = templateNameDraft.trim();
    if (!clean) return;
    const snapshot = useEditorStyleStore.getState().getSnapshot();
    const saved = await saveChannelTemplate({
      name: clean,
      snapshot,
      logoFile,
    });
    setChannelTemplates((prev) => [saved, ...prev]);
    setTemplateNameDraft('');
    setShowSaveTemplate(false);
    onNotify(`Đã lưu mẫu kênh "${saved.name}" (gồm style, che sub, lồng tiếng${logoFile ? ' & Logo' : ''}).`);
  };

  const handleApplyChannelTemplate = (tpl: ChannelTemplateRecord) => {
    useEditorStyleStore.getState().applyTemplateSnapshot(tpl.snapshot);
    if (tpl.logoFile) {
      setLogoFile(tpl.logoFile);
    }
    onNotify(`Đã áp dụng mẫu kênh "${tpl.name}". Bấm "Lưu" để lưu vào dự án.`);
  };

  const handleDeleteChannelTemplate = async (id: string, name: string) => {
    await deleteChannelTemplate(id);
    setChannelTemplates((prev) => prev.filter((t) => t.id !== id));
    onNotify(`Đã xóa mẫu kênh "${name}".`);
  };

  const activeVideoFile = externalVideoFile ?? localVideoFile;
  const openModalRequest = useExportManagerStore((s) => s.openModalRequest);
  const clearOpenModalRequest = useExportManagerStore(
    (s) => s.clearOpenModalRequest,
  );

  // Open export modal when user clicks "Mở" / "Xem trước" on the global FloatingExportPill
  useEffect(() => {
    if (openModalRequest && openModalRequest.projectId === project._id) {
      const timer = window.setTimeout(() => {
        setBurnOpen(true);
        clearOpenModalRequest();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [openModalRequest, project._id, clearOpenModalRequest]);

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
  const dubbing = useEditorStyleStore((s) => s.dubbing);
  const setPreset = useEditorStyleStore((s) => s.setPreset);
  const updateStyle = useEditorStyleStore((s) => s.updateStyle);
  const updateBlurBox = useEditorStyleStore((s) => s.updateBlurBox);
  const updateVideoEdit = useEditorStyleStore((s) => s.updateVideoEdit);
  const updateOverlay = useEditorStyleStore((s) => s.updateOverlay);
  const updateDubbing = useEditorStyleStore((s) => s.updateDubbing);
  const resetStyle = useEditorStyleStore((s) => s.resetStyle);

  // Unified Studio Undo / Redo across timeline, subtitles, video canvas & inspector
  const historyPast = useStudioHistoryStore((s) => s.past);
  const historyFuture = useStudioHistoryStore((s) => s.future);
  const canUndo = historyPast.length > 0;
  const canRedo = historyFuture.length > 0;
  const undoLabel = historyPast[historyPast.length - 1]?.label;
  const redoLabel = historyFuture[historyFuture.length - 1]?.label;

  const handleStudioUndo = useCallback(() => {
    const entry = useStudioHistoryStore.getState().popUndo();
    if (!entry) return;
    if (entry.kind === 'style' && entry.beforeStyle) {
      useEditorStyleStore.getState().restoreSnapshot(entry.beforeStyle);
    } else if (entry.kind === 'cues' && entry.beforeCues) {
      onRestoreCuesFromHistory(entry.beforeCues);
    }
  }, [onRestoreCuesFromHistory]);

  const handleStudioRedo = useCallback(() => {
    const entry = useStudioHistoryStore.getState().popRedo();
    if (!entry) return;
    if (entry.kind === 'style' && entry.afterStyle) {
      useEditorStyleStore.getState().restoreSnapshot(entry.afterStyle);
    } else if (entry.kind === 'cues' && entry.afterCues) {
      onRestoreCuesFromHistory(entry.afterCues);
    }
  }, [onRestoreCuesFromHistory]);

  // Load cached dubbing audio from IndexedDB when switching projects OR when a background dubbing job completes
  useEffect(() => {
    let active = true;
    void loadDubbingCacheForProject(project._id).then((cached) => {
      if (!active) return;
      if (cached) {
        setDubClips(cached.clips);
        setDubMasterBlob(cached.masterWavBlob);
        if (dubCompletedSeq > 0) {
          const currentDubbing = useEditorStyleStore.getState().dubbing;
          const disabledKey = project.cues
            .filter((c) => c.disabled)
            .map((c) => c.id)
            .join(',');
          lastComposedParamsRef.current = `${currentDubbing.ratePercent}|${currentDubbing.autoFit}|${disabledKey}`;
          if (!currentDubbing.enabled) {
            useEditorStyleStore.getState().updateDubbing({ enabled: true });
          }
        }
      } else {
        setDubClips({});
        setDubMasterBlob(null);
      }
      setDubError(null);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project._id, dubCompletedSeq]);

  // Strict Mode-safe object URL for master dubbing WAV track
  useEffect(() => {
    if (!dubMasterBlob) {
      const timer = window.setTimeout(() => setDubMasterUrl(null), 0);
      return () => window.clearTimeout(timer);
    }
    const nextUrl = URL.createObjectURL(dubMasterBlob);
    const timer = window.setTimeout(() => {
      setDubMasterUrl(nextUrl);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(nextUrl);
    };
  }, [dubMasterBlob]);

  const outputDims = useMemo(
    () =>
      resolveOutputDimensions(
        videoMeta.width,
        videoMeta.height,
        videoEdit.aspectRatio,
      ),
    [videoMeta.width, videoMeta.height, videoEdit.aspectRatio],
  );

  const cues = project.cues;
  const disabledCuesCount = useMemo(
    () => cues.filter((c) => c.disabled).length,
    [cues],
  );
  const translatedCuesCount = useMemo(
    () =>
      cues.filter(
        (c) => !c.disabled && cleanSubtitleForDubbing(c.vi?.trim() || '').length > 0,
      ).length,
    [cues],
  );

  const dubDurationsByCueId = useMemo(() => {
    const map: Record<number, number> = {};
    for (const [idStr, clip] of Object.entries(dubClips)) {
      map[Number(idStr)] = clip.durationMs;
    }
    return map;
  }, [dubClips]);

  const dubBaseSpeed = useMemo(
    () => getDubbingBaseSpeedMultiplier(dubbing.voiceId, dubbing.ratePercent),
    [dubbing.voiceId, dubbing.ratePercent],
  );

  const dubPlan = useMemo(
    () =>
      computeCueDubbingPlan(
        cues,
        dubDurationsByCueId,
        dubbing.autoFit,
        MAX_AUTO_FIT_SPEED,
        dubBaseSpeed,
      ),
    [cues, dubDurationsByCueId, dubbing.autoFit, dubBaseSpeed],
  );

  const overflowCueIds = useMemo(
    () => new Set(dubPlan.filter((p) => p.overflowMs > 0).map((p) => p.cueId)),
    [dubPlan],
  );

  const staleDubbingCueIds = useMemo(() => {
    const stale = new Set<number>();
    for (const cue of cues) {
      if (cue.disabled) continue;
      const text = cleanSubtitleForDubbing(cue.vi?.trim() || '');
      if (!text) continue;
      const expectedHash = computeDubbingCueHash(
        text,
        dubbing.voiceId,
        dubbing.ratePercent,
        dubbing.pitchHz,
      );
      const cached = dubClips[cue.id];
      if (
        !cached ||
        cached.hash !== expectedHash ||
        !isMatchingDubbingProvider(cached.provider, dubbing.voiceId)
      ) {
        stale.add(cue.id);
      }
    }
    return stale;
  }, [cues, dubClips, dubbing.voiceId, dubbing.ratePercent, dubbing.pitchHz]);

  const hasDubbingTrack = dubMasterBlob !== null && dubPlan.length > 0;
  // Union of original subtitle cues + AI dubbing clips with 2s gap bridging so
  // original audio stays smoothly ducked even when Vietnamese narration finishes
  // before the original speaker stops talking.
  const duckedIntervals = useMemo(
    () => computeDuckedIntervals(cues, dubPlan),
    [cues, dubPlan],
  );

  // Sync volume onto <video> and <audio> (static / seek / non-ducking modes)
  useEffect(() => {
    const videoEl = videoRef.current;
    const dubEl = dubAudioRef.current;

    if (videoEl) {
      if (videoEdit.muted) {
        videoEl.muted = true;
      } else if (dubbing.enabled && hasDubbingTrack) {
        if (dubbing.audioMode === 'replace') {
          videoEl.muted = true;
        } else if (dubbing.audioMode === 'mix') {
          videoEl.muted = false;
          videoEl.volume = Math.min(1, Math.max(0, dubbing.originalVolume));
        } else {
          // Initialize ducking level immediately on pause/seek/play start so
          // the very first millisecond of a sentence is already ducked.
          // While actively playing, the 60fps rAF loop below owns smooth ramping.
          videoEl.muted = false;
          if (!playing) {
            const nowMs = Math.round(videoEl.currentTime * 1000);
            const ducked = isTimeInDuckedIntervals(duckedIntervals, nowMs);
            const targetVol = ducked
              ? dubbing.originalVolume
              : videoEdit.volume;
            videoEl.volume = Math.min(1, Math.max(0, targetVol));
          }
        }
      } else {
        videoEl.muted = false;
        videoEl.volume = Math.min(1, Math.max(0, videoEdit.volume));
      }
    }

    if (dubEl) {
      dubEl.muted = !dubbing.enabled || !dubMasterUrl;
      dubEl.volume = Math.min(1, Math.max(0, dubbing.dubVolume));
    }
  }, [
    videoEdit.muted,
    videoEdit.volume,
    videoElement,
    dubbing.enabled,
    dubbing.audioMode,
    dubbing.originalVolume,
    dubbing.dubVolume,
    duckedIntervals,
    hasDubbingTrack,
    dubMasterUrl,
    currentTimeMs,
    playing,
  ]);

  // 60fps smooth union-speech Auto-Ducking ramp during active playback
  useEffect(() => {
    if (
      !playing ||
      videoEdit.muted ||
      !dubbing.enabled ||
      !hasDubbingTrack ||
      dubbing.audioMode !== 'ducking'
    ) {
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (ts: number) => {
      const videoEl = videoRef.current;
      if (videoEl && !videoEl.paused) {
        const dtMs = Math.min(60, Math.max(4, ts - lastTs));
        lastTs = ts;
        const nowMs = videoEl.currentTime * 1000;
        const shouldDuck = isTimeInDuckedIntervals(duckedIntervals, nowMs);
        const target = Math.min(
          1,
          Math.max(0, shouldDuck ? dubbing.originalVolume : videoEdit.volume),
        );
        const current = videoEl.volume;
        const diff = target - current;
        if (Math.abs(diff) > 0.004) {
          // Fast smooth duck-down (~90ms), very gentle rise-up (~500ms) only on long silent breaks
          const tauMs = diff < 0 ? 90 : 500;
          const alpha = Math.min(1, dtMs / tauMs);
          videoEl.volume = Math.min(1, Math.max(0, current + diff * alpha));
        } else if (current !== target) {
          videoEl.volume = target;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    playing,
    videoEdit.muted,
    videoEdit.volume,
    dubbing.enabled,
    dubbing.audioMode,
    dubbing.originalVolume,
    hasDubbingTrack,
    duckedIntervals,
  ]);

  // High-precision 60fps auto-stop when playing a single subtitle segment via its speaker button
  useEffect(() => {
    if (segmentPlayCueId === null || !playing) return;
    let rafId = 0;
    const tick = () => {
      const seg = segmentPlayRef.current;
      const el = videoRef.current;
      if (!seg || !el || el.paused) return;
      const nowMs = el.currentTime * 1000;
      if (nowMs >= seg.endMs - 12) {
        el.pause();
        const clampedSec = Math.min(
          Number.isFinite(el.duration) ? el.duration : seg.endMs / 1000,
          seg.endMs / 1000,
        );
        el.currentTime = clampedSec;
        setCurrentTimeMs(seg.endMs);
        if (dubAudioRef.current) {
          dubAudioRef.current.pause();
          dubAudioRef.current.currentTime = clampedSec;
        }
        segmentPlayRef.current = null;
        setSegmentPlayCueId(null);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [segmentPlayCueId, playing]);

  // Pause/resume dubbing audio immediately if toggled mid-playback
  useEffect(() => {
    const dubEl = dubAudioRef.current;
    const videoEl = videoRef.current;
    if (!dubEl) return;
    if (dubbing.enabled && dubMasterUrl && playing && videoEl && !videoEl.paused) {
      dubEl.currentTime = videoEl.currentTime;
      void dubEl.play().catch(() => {});
    } else if (!dubbing.enabled || !playing) {
      dubEl.pause();
    }
  }, [dubbing.enabled, dubMasterUrl, playing]);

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

  const scrollCueCardIntoView = useCallback((cueId: number) => {
    const container = cueListRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-cue-id="${cueId}"]`,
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
  }, []);

  const [timelineScrollReq, setTimelineScrollReq] = useState<{
    cueId: number;
    seq: number;
  } | null>(null);

  // Smoothly scroll the bilingual script panel whenever the user clicks a cue on the Timeline
  useEffect(() => {
    if (!timelineScrollReq || leftTab !== 'script') return;
    const { cueId } = timelineScrollReq;
    const rafId = window.requestAnimationFrame(() => {
      scrollCueCardIntoView(cueId);
    });
    const refineTimer = window.setTimeout(() => {
      scrollCueCardIntoView(cueId);
    }, 120);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(refineTimer);
    };
  }, [timelineScrollReq, leftTab, scrollCueCardIntoView]);

  // Auto-scroll inner cue list to keep the currently playing subtitle centered
  useEffect(() => {
    if (!autoFollowPlayback || !playing || leftTab !== 'script' || activePlaybackCueId === null) {
      return;
    }
    if (document.activeElement?.tagName === 'TEXTAREA') {
      return;
    }
    scrollCueCardIntoView(activePlaybackCueId);
  }, [autoFollowPlayback, playing, leftTab, activePlaybackCueId, scrollCueCardIntoView]);

  const previewCue =
    activeTimeCue ??
    (videoUrl ? undefined : focusedCue && !focusedCue.disabled ? focusedCue : undefined);
  const previewText =
    previewCue && !previewCue.disabled
      ? previewCue.vi?.trim() || previewCue.zh
      : '';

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

  const videoCssFilter = useMemo(
    () => buildVideoCssFilter(videoEdit),
    [videoEdit],
  );
  const videoZoom = Math.min(1.35, Math.max(1, videoEdit.zoom ?? 1));
  const videoTransform = useMemo(() => {
    const flip = Boolean(videoEdit.flipHorizontal);
    if (!flip && videoZoom <= 1.001) return undefined;
    const sx = flip ? -videoZoom : videoZoom;
    return `scale(${sx.toFixed(3)}, ${videoZoom.toFixed(3)})`;
  }, [videoEdit.flipHorizontal, videoZoom]);

  const useBlurredBgPreview = Boolean(
    activeVideoFile &&
      videoUrl &&
      videoEdit.aspectRatio !== 'original' &&
      videoEdit.backgroundMode === 'blur',
  );

  // Paint lightweight 180px blurred video background frame behind letterboxed aspect ratios
  useEffect(() => {
    if (!useBlurredBgPreview) return;
    const videoEl = videoRef.current;
    const bgCanvas = bgBlurCanvasRef.current;
    if (!videoEl || !bgCanvas) return;
    const ctx = bgCanvas.getContext('2d');
    if (!ctx) return;

    const paint = () => {
      if (videoEl.readyState < 2 || videoEl.videoWidth === 0) return;
      const cw = bgCanvas.width;
      const ch = bgCanvas.height;
      const sw = videoEl.videoWidth;
      const sh = videoEl.videoHeight;
      const scale = Math.max(cw / sw, ch / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      const dx = (cw - dw) / 2;
      const dy = (ch - dh) / 2;
      ctx.save();
      ctx.clearRect(0, 0, cw, ch);
      if (videoEdit.flipHorizontal) {
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, dx, dy, dw, dh);
      ctx.restore();
    };

    paint();
    videoEl.addEventListener('loadeddata', paint);
    videoEl.addEventListener('seeked', paint);

    let rafId = 0;
    let lastPaint = 0;
    const loop = (ts: number) => {
      if (ts - lastPaint >= 50) {
        lastPaint = ts;
        paint();
      }
      rafId = window.requestAnimationFrame(loop);
    };
    if (playing) {
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      videoEl.removeEventListener('loadeddata', paint);
      videoEl.removeEventListener('seeked', paint);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [useBlurredBgPreview, playing, videoEdit.flipHorizontal, currentTimeMs]);

  const stageFadeOverlayOpacity = useMemo(() => {
    if (!videoEdit.fadeInOut) return 0;
    const startMs = Math.max(0, videoEdit.trimStartMs);
    const endMs =
      videoEdit.trimEndMs !== null && videoEdit.trimEndMs > startMs
        ? videoEdit.trimEndMs
        : videoMeta.durationMs;
    if (endMs - startMs <= 600) return 0;
    const inAlpha = Math.min(1, Math.max(0, (currentTimeMs - startMs) / 500));
    const outAlpha = Math.min(1, Math.max(0, (endMs - currentTimeMs) / 500));
    return Math.max(0, 1 - Math.min(inAlpha, outAlpha));
  }, [
    videoEdit.fadeInOut,
    videoEdit.trimStartMs,
    videoEdit.trimEndMs,
    videoMeta.durationMs,
    currentTimeMs,
  ]);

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
        if (e.shiftKey) handleStudioRedo();
        else handleStudioUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (isEditing) return;
        e.preventDefault();
        handleStudioRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setLeftTab('script');
        setMobileTab('script');
        setShowReplaceBar(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return;
      }

      if (e.key === 'Escape' && theaterMode) {
        e.preventDefault();
        setTheaterMode(false);
        return;
      }

      if (e.code === 'Space' && !isEditing && videoRef.current) {
        e.preventDefault();
        clearSegmentPlay();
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
  }, [theaterMode, handleStudioUndo, handleStudioRedo, clearSegmentPlay]);

  // Split-pane divider pointer handlers (Desktop horizontal + Mobile vertical video resize)
  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = splitDragRef.current;
      if (drag) {
        const row = workspaceRowRef.current;
        if (!row) return;
        const rect = row.getBoundingClientRect();
        if (rect.width <= 0) return;
        const deltaPct = ((e.clientX - drag.startX) / rect.width) * 100;
        const nextPct = Math.min(
          MAX_LEFT_PCT,
          Math.max(MIN_LEFT_PCT, drag.startPct + deltaPct),
        );
        setLeftPct(Math.round(nextPct * 10) / 10);
        return;
      }

      const mobileDrag = mobileSplitDragRef.current;
      if (mobileDrag) {
        const vh = window.innerHeight || 800;
        const deltaDvh = ((e.clientY - mobileDrag.startY) / vh) * 100;
        const nextDvh = Math.min(
          MAX_MOBILE_VIDEO_DVH,
          Math.max(MIN_MOBILE_VIDEO_DVH, mobileDrag.startDvh + deltaDvh),
        );
        setMobileVideoDvh(Math.round(nextDvh * 10) / 10);
      }
    };
    const handleUp = () => {
      if (!splitDragRef.current && !mobileSplitDragRef.current) return;
      splitDragRef.current = null;
      mobileSplitDragRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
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

  // Drag/resize pointer handlers with CapCut-style magnetic center snap & guide lines
  useEffect(() => {
    const SNAP_THRESHOLD = 0.02;
    const RESIZE_SNAP_THRESHOLD = 0.015;

    const updateGuides = (vertical: boolean, horizontal: boolean) => {
      setSnapGuides((prev) =>
        prev.vertical === vertical && prev.horizontal === horizontal
          ? prev
          : { vertical, horizontal },
      );
    };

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
        const rawY = Math.min(0.94, Math.max(0.08, drag.initialY + dy));
        const snapV = Math.abs(rawX - 0.5) < SNAP_THRESHOLD;
        const snapH = Math.abs(rawY - 0.5) < SNAP_THRESHOLD;
        updateGuides(snapV, snapH);
        updateStyle({
          positionX: snapV ? 0.5 : rawX,
          positionY: snapH ? 0.5 : rawY,
        });
      } else if (drag.mode === 'blur-move') {
        const rawX = Math.min(1 - drag.initialW, Math.max(0, drag.initialX + dx));
        const rawY = Math.min(1 - drag.initialH, Math.max(0, drag.initialY + dy));
        const centerX = rawX + drag.initialW / 2;
        const centerY = rawY + drag.initialH / 2;
        const snapV = Math.abs(centerX - 0.5) < SNAP_THRESHOLD;
        const snapH = Math.abs(centerY - 0.5) < SNAP_THRESHOLD;
        const nextX = snapV
          ? Math.min(1 - drag.initialW, Math.max(0, 0.5 - drag.initialW / 2))
          : rawX;
        const nextY = snapH
          ? Math.min(1 - drag.initialH, Math.max(0, 0.5 - drag.initialH / 2))
          : rawY;
        updateGuides(snapV, snapH);
        updateBlurBox({ x: nextX, y: nextY });
      } else if (drag.mode.startsWith('blur-resize-')) {
        const dir = drag.mode.slice('blur-resize-'.length);
        let nextX = drag.initialX;
        let nextY = drag.initialY;
        let nextW = drag.initialW;
        let nextH = drag.initialH;

        if (dir.includes('w')) {
          const rightEdge = drag.initialX + drag.initialW;
          const maxLeft = rightEdge - MIN_BLUR_W;
          nextX = Math.min(maxLeft, Math.max(0, drag.initialX + dx));
          nextW = rightEdge - nextX;
          if (Math.abs(nextX + nextW / 2 - 0.5) < RESIZE_SNAP_THRESHOLD) {
            const snappedLeft = 1 - rightEdge;
            if (snappedLeft >= 0 && rightEdge - snappedLeft >= MIN_BLUR_W) {
              nextX = snappedLeft;
              nextW = rightEdge - snappedLeft;
            }
          }
        }
        if (dir.includes('e')) {
          nextW = Math.min(
            1 - drag.initialX,
            Math.max(MIN_BLUR_W, drag.initialW + dx),
          );
          if (Math.abs(nextX + nextW / 2 - 0.5) < RESIZE_SNAP_THRESHOLD) {
            const snappedW = (0.5 - nextX) * 2;
            if (snappedW >= MIN_BLUR_W && nextX + snappedW <= 1) {
              nextW = snappedW;
            }
          }
        }
        if (dir.includes('n')) {
          const bottomEdge = drag.initialY + drag.initialH;
          const maxTop = bottomEdge - MIN_BLUR_H;
          nextY = Math.min(maxTop, Math.max(0, drag.initialY + dy));
          nextH = bottomEdge - nextY;
          if (Math.abs(nextY + nextH / 2 - 0.5) < RESIZE_SNAP_THRESHOLD) {
            const snappedTop = 1 - bottomEdge;
            if (snappedTop >= 0 && bottomEdge - snappedTop >= MIN_BLUR_H) {
              nextY = snappedTop;
              nextH = bottomEdge - snappedTop;
            }
          }
        }
        if (dir.includes('s')) {
          nextH = Math.min(
            1 - drag.initialY,
            Math.max(MIN_BLUR_H, drag.initialH + dy),
          );
          if (Math.abs(nextY + nextH / 2 - 0.5) < RESIZE_SNAP_THRESHOLD) {
            const snappedH = (0.5 - nextY) * 2;
            if (snappedH >= MIN_BLUR_H && nextY + snappedH <= 1) {
              nextH = snappedH;
            }
          }
        }

        const snapV = Math.abs(nextX + nextW / 2 - 0.5) < 0.004;
        const snapH = Math.abs(nextY + nextH / 2 - 0.5) < 0.004;
        updateGuides(snapV, snapH);
        updateBlurBox({ x: nextX, y: nextY, width: nextW, height: nextH });
      } else if (drag.mode === 'logo-move') {
        const rawX = Math.min(0.95, Math.max(0.05, drag.initialX + dx));
        const rawY = Math.min(0.95, Math.max(0.05, drag.initialY + dy));
        const snapV = Math.abs(rawX - 0.5) < SNAP_THRESHOLD;
        const snapH = Math.abs(rawY - 0.5) < SNAP_THRESHOLD;
        updateGuides(snapV, snapH);
        updateOverlay({
          logoX: snapV ? 0.5 : rawX,
          logoY: snapH ? 0.5 : rawY,
        });
      }
    };

    const handlePointerUp = () => {
      dragStateRef.current.mode = null;
      updateGuides(false, false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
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
      if (
        qaFilter === 'untranslated' &&
        (cue.disabled || (cue.vi && cue.vi.trim().length > 0))
      ) {
        return false;
      }
      if (qaFilter === 'disabled' && !cue.disabled) {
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
    clearSegmentPlay();
    const el = videoRef.current;
    const dubEl = dubAudioRef.current;
    setCurrentTimeMs(ms);
    const targetSec = Math.max(0, ms / 1000);
    if (el && Number.isFinite(el.duration)) {
      el.currentTime = Math.min(el.duration, targetSec);
    }
    if (dubEl && Number.isFinite(dubEl.duration)) {
      dubEl.currentTime = Math.min(dubEl.duration, targetSec);
    }
  };

  const handlePlaySingleCue = (cue: SubtitleCue) => {
    const el = videoRef.current;
    if (!el || !videoUrl) {
      setSelectedCueId(cue.id);
      handleSeekMs(cue.startMs);
      return;
    }

    // Clicking the active segment's button again stops playback immediately
    if (segmentPlayRef.current?.cueId === cue.id && !el.paused) {
      clearSegmentPlay();
      el.pause();
      return;
    }

    const dubItem =
      dubbing.enabled && hasDubbingTrack && !cue.disabled
        ? dubPlan.find((p) => p.cueId === cue.id)
        : undefined;
    const targetEndMs = Math.max(
      cue.startMs + 150,
      cue.endMs,
      dubItem ? dubItem.endMs : cue.endMs,
    );

    setSelectedCueId(cue.id);
    const startSec = Math.max(0, cue.startMs / 1000);
    setCurrentTimeMs(cue.startMs);
    if (Number.isFinite(el.duration)) {
      el.currentTime = Math.min(el.duration, startSec);
    } else {
      el.currentTime = startSec;
    }
    if (dubAudioRef.current && Number.isFinite(dubAudioRef.current.duration)) {
      dubAudioRef.current.currentTime = Math.min(
        dubAudioRef.current.duration,
        startSec,
      );
    }

    segmentPlayRef.current = { cueId: cue.id, endMs: targetEndMs };
    setSegmentPlayCueId(cue.id);
    void el.play().catch(() => {
      clearSegmentPlay();
    });
  };

  const handleGenerateAllDubbing = () => {
    if (translatedCuesCount === 0) {
      setDubError('Chưa có dòng phụ đề tiếng Việt nào để lồng tiếng.');
      return;
    }
    if (dubGenerating) return;

    setDubError(null);
    clearDubbingJobError(project._id);
    startDubbingJob({
      projectId: project._id,
      projectTitle: project.title,
      cues,
      config: dubbing,
      existingClips: dubClips,
      videoDurationMs: videoMeta.durationMs,
      translatedCuesCount,
      expectedTotal: staleDubbingCueIds.size || translatedCuesCount,
    });
  };

  const handleRegenerateSingleCue = async (cue: SubtitleCue) => {
    setRegeneratingCueId(cue.id);
    setDubError(null);
    try {
      const { clip } = await synthesizeSingleCueDubbing({
        cue,
        config: dubbing,
      });
      const effectivePitch = dubbing.voiceId.startsWith('google_')
        ? 0
        : dubbing.pitchHz;
      const expectedVoicePrefix = `v3|${dubbing.voiceId}|${effectivePitch}|`;
      // Preserve ONLY clips from the exact same voice + pitch + provider family so tracks never mix voices or tones
      const filteredExisting: Record<number, StoredDubbingClip> = {};
      for (const [idStr, existing] of Object.entries(dubClips)) {
        if (
          isMatchingDubbingProvider(existing.provider, dubbing.voiceId) &&
          existing.hash.startsWith(expectedVoicePrefix)
        ) {
          filteredExisting[Number(idStr)] = existing;
        }
      }
      const nextClips = { ...filteredExisting, [cue.id]: clip };
      const { masterWavBlob } = await composeMasterDubbingWav({
        cues,
        clips: nextClips,
        videoDurationMs: videoMeta.durationMs,
        autoFit: dubbing.autoFit,
        baseSpeedMultiplier: dubBaseSpeed,
      });
      setDubClips(nextClips);
      setDubMasterBlob(masterWavBlob);
      const disabledKey = cues
        .filter((c) => c.disabled)
        .map((c) => c.id)
        .join(',');
      lastComposedParamsRef.current = `${dubbing.ratePercent}|${dubbing.autoFit}|${disabledKey}`;
      void saveDubbingCacheForProject(project._id, nextClips, masterWavBlob);
      if (!dubbing.enabled) {
        updateDubbing({ enabled: true });
      }
      onNotify(`Đã cập nhật giọng đọc AI đồng nhất cho dòng #${cue.id}.`);
    } catch (err: unknown) {
      setDubError(
        err instanceof Error
          ? err.message
          : `Không tạo lại được giọng cho dòng #${cue.id}.`,
      );
    } finally {
      setRegeneratingCueId(null);
    }
  };

  // Instantly re-render Master WAV via pitch-preserving WSOLA whenever Speed, Auto-Fit,
  // or disabled/enabled cue toggles change (works in ~0.25s with zero network requests).
  useEffect(() => {
    if (Object.keys(dubClips).length === 0 || dubGenerating) return;
    const disabledKey = cues
      .filter((c) => c.disabled)
      .map((c) => c.id)
      .join(',');
    const paramKey = `${dubbing.ratePercent}|${dubbing.autoFit}|${disabledKey}`;
    if (lastComposedParamsRef.current === null) {
      lastComposedParamsRef.current = paramKey;
      return;
    }
    if (lastComposedParamsRef.current === paramKey) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setDubRecomposing(true);
      const nextBaseSpeed = getDubbingBaseSpeedMultiplier(
        dubbing.voiceId,
        dubbing.ratePercent,
      );
      void composeMasterDubbingWav({
        cues,
        clips: dubClips,
        videoDurationMs: videoMeta.durationMs,
        autoFit: dubbing.autoFit,
        baseSpeedMultiplier: nextBaseSpeed,
      })
        .then(({ masterWavBlob }) => {
          if (cancelled) return;
          lastComposedParamsRef.current = paramKey;
          setDubMasterBlob(masterWavBlob);
          void saveDubbingCacheForProject(project._id, dubClips, masterWavBlob);
        })
        .catch(() => {
          // Ignore recompose errors if cancelled/empty
        })
        .finally(() => {
          if (!cancelled) setDubRecomposing(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    dubbing.ratePercent,
    dubbing.autoFit,
    dubbing.voiceId,
    dubClips,
    dubGenerating,
    cues,
    videoMeta.durationMs,
    project._id,
  ]);

  const handleClearDubbing = async () => {
    clearDubbingJob(project._id);
    lastComposedParamsRef.current = null;
    setDubClips({});
    setDubMasterBlob(null);
    setDubError(null);
    updateDubbing({ enabled: false });
    await deleteDubbingCacheForProject(project._id);
    onNotify('Đã xóa track lồng tiếng AI của dự án này.');
  };

  const handleDownloadDubbingAudio = () => {
    if (!dubMasterBlob) {
      setInspectorTab('voice');
      setMobileTab('voice');
      onNotify('Hãy bấm "Tạo giọng đọc AI" ở tab Lồng tiếng trước khi tải audio.');
      return;
    }
    const url = URL.createObjectURL(dubMasterBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title.replace(/[^\w\-. ]+/g, '_').trim() || 'dubbing'}-ai-voice.wav`;
    a.click();
    URL.revokeObjectURL(url);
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

  const showLeftOnMobile = mobileTab === 'script' || mobileTab === 'glossary';
  const activeMobileInspectorMeta = MOBILE_STUDIO_TABS.find(
    (t) => t.id === inspectorTab,
  );

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
      {/* Upper 3-Column Resizable NLE Workspace — Desktop 3-column, Mobile CapCut-style pinned Video + active panel */}
      <div
        ref={workspaceRowRef}
        className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row gap-1.5 sm:gap-2 lg:gap-0 p-1.5 sm:p-2 lg:p-2.5 max-w-[1680px] w-full mx-auto"
      >
        {/* LEFT COLUMN (resizable): Bilingual Script + Glossary & Pronouns */}
        <section
          style={{ ['--left-pct' as string]: `${leftPct}%` }}
          className={`${
            showLeftOnMobile ? 'flex flex-1 order-3 lg:order-none' : 'hidden'
          } lg:flex lg:flex-none lg:w-[var(--left-pct)] lg:shrink-0 min-h-0 overflow-hidden rounded-xl bg-surface-low border border-outline-variant/60 p-2 lg:p-2.5 flex-col gap-2`}
        >
          {/* Top Switcher & AI Controls */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 lg:gap-2">
            <div className="hidden lg:inline-flex items-center gap-1 p-1 rounded-full bg-surface-container">
              <button
                type="button"
                onClick={() => {
                  setLeftTab('script');
                  setMobileTab('script');
                }}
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
                onClick={() => {
                  setLeftTab('glossary');
                  setMobileTab('glossary');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  leftTab === 'glossary'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Từ điển &amp; Xưng hô ({project.glossary.length})
              </button>
            </div>

            {leftTab === 'glossary' ? (
              <div className="flex lg:hidden items-center justify-between w-full px-0.5">
                <span className="font-heading text-xs font-bold text-on-surface">
                  Từ điển &amp; Xưng hô ({project.glossary.length})
                </span>
              </div>
            ) : null}

            {leftTab === 'script' ? (
              <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
                {onChangeTargetLanguage ? (
                  <Select
                    value={project.targetLanguage ?? 'vi'}
                    onValueChange={(value) => {
                      if (value) onChangeTargetLanguage(value as TargetLanguage);
                    }}
                  >
                    <SelectTrigger
                      className="h-7 w-[92px] rounded-full border-0 bg-surface-high text-[10px] font-semibold text-primary px-2"
                      title="Ngôn ngữ phụ đề đầu ra"
                    >
                      <SelectValue>
                        {(project.targetLanguage ?? 'vi') === 'en-US'
                          ? 'Anh-Mỹ'
                          : (project.targetLanguage ?? 'vi') === 'none'
                            ? 'Sub gốc'
                            : 'Tiếng Việt'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="vi">Tiếng Việt</SelectItem>
                      <SelectItem value="en-US">Anh-Mỹ (en-US)</SelectItem>
                      <SelectItem value="none">Sub gốc (Không dịch)</SelectItem>
                    </SelectContent>
                  </Select>
                ) : null}

                <Select
                  value={project.preset}
                  onValueChange={(value) => {
                    if (value) onChangePreset(value as TranslationPresetId);
                  }}
                >
                  <SelectTrigger className="h-7 flex-1 min-w-[115px] lg:flex-none lg:w-[140px] rounded-full border-0 bg-surface-high text-[11px] font-semibold text-on-surface px-2.5">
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

                {(project.targetLanguage ?? 'vi') !== 'none' ? (
                  <button
                    type="button"
                    disabled={startingTranslation || isTranslating}
                    onClick={onStartTranslation}
                    className="inline-flex items-center gap-1 rounded-full bg-primary-container text-on-primary-container px-3 py-1 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {isTranslating ? 'Đang dịch...' : 'Dịch AI'}
                  </button>
                ) : null}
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
              {/* Search & Filter Row (horizontal scroll strip on mobile, wrapped on desktop) */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:flex-wrap lg:overflow-visible lg:pb-0">
                <div className="relative flex-1 min-w-[130px] shrink-0 lg:shrink">
                  <Search className="pointer-events-none h-3 w-3 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    placeholder="Tìm #id, ZH, VI..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-full bg-surface-container pl-7 pr-2.5 py-1 text-[11px] text-on-surface placeholder:text-on-surface-variant/60 border-0 focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setShowReplaceBar((prev) => !prev)}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                    showReplaceBar
                      ? 'bg-primary-container text-primary border border-primary/40'
                      : 'bg-surface-high text-on-surface hover:bg-surface-highest border border-transparent'
                  }`}
                  title="Tìm & Thay thế hàng loạt trong bản dịch tiếng Việt (Ctrl+H)"
                >
                  <Replace className="h-3 w-3" />
                  Thay thế
                </button>

                {onSmartResegment ? (
                  <button
                    type="button"
                    disabled={savingCues || isTranslating || resegmentingCues}
                    onClick={onSmartResegment}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full bg-primary/15 border border-primary/35 px-2 py-1 text-[10px] font-semibold text-primary hover:bg-primary/25 disabled:opacity-50 cursor-pointer"
                    title="Tái ngắt câu & thêm dấu câu theo ngữ nghĩa AI, giữ nguyên chính xác mốc thời gian"
                  >
                    {resegmentingCues ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    {resegmentingCues ? 'Đang ngắt...' : 'Ngắt câu AI'}
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={savingCues || isTranslating}
                  onClick={onAutoSplitLongCues}
                  className="shrink-0 inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-1 text-[10px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-50 cursor-pointer"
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
                    onReplaceCues(cleaned, changedIds, false, 'Xóa dấu câu cuối');
                    onNotify(
                      `Đã bỏ dấu , / . cuối ở ${changedIds.length} dòng. Bấm "Lưu" để lưu lên server.`,
                    );
                  }}
                  className="shrink-0 inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-1 text-[10px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-50 cursor-pointer"
                  title="Xóa dấu phẩy (,) và dấu chấm đơn (.) thừa ở cuối mỗi dòng phụ đề"
                >
                  <Eraser className="h-3 w-3 text-sky-accent" />
                  Bỏ , . cuối
                </button>

                <button
                  type="button"
                  onClick={() => setAutoFollowPlayback((prev) => !prev)}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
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
                    ...(disabledCuesCount > 0 || qaFilter === 'disabled'
                      ? ([['disabled', `Ẩn (${disabledCuesCount})`]] as Array<
                          [QaFilter, string]
                        >)
                      : []),
                  ] as Array<[QaFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setQaFilter(key)}
                    className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                      qaFilter === key
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Inline Find & Replace Bar (Ctrl+H) */}
              {showReplaceBar ? (() => {
                const matchStats = countMatchesInCues(
                  cues,
                  searchQuery,
                  replaceCaseSensitive,
                );
                return (
                  <div className="rounded-xl border border-outline-variant/80 bg-surface-container/90 px-2.5 py-2 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="Thay bằng (trong lời thoại tiếng Việt)..."
                        value={replaceQuery}
                        onChange={(e) => setReplaceQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && searchQuery && matchStats.totalMatches > 0) {
                            e.preventDefault();
                            const res = replaceInCues(
                              cues,
                              searchQuery,
                              replaceQuery,
                              replaceCaseSensitive,
                            );
                            if (res.changedIds.length > 0) {
                              setLastReplaceUndo({
                                prevCues: cues,
                                changedIds: res.changedIds,
                              });
                              onReplaceCues(res.cues, res.changedIds, false, 'Thay thế hàng loạt');
                              onNotify(
                                `Đã thay ${res.totalReplacements} vị trí ở ${res.changedIds.length} dòng. Bấm "Lưu" để ghi lên server.`,
                              );
                            }
                          }
                        }}
                        className="flex-1 min-w-0 rounded-lg bg-surface-lowest px-2.5 py-1 text-[11px] text-on-surface placeholder:text-on-surface-variant/60 border border-outline-variant/60 focus:outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => setReplaceCaseSensitive((v) => !v)}
                        title="Phân biệt chữ HOA / thường"
                        className={`h-6 px-2 rounded-lg font-mono text-[10px] font-bold transition-colors cursor-pointer ${
                          replaceCaseSensitive
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-surface-high text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        Aa
                      </button>
                      <button
                        type="button"
                        disabled={!searchQuery || matchStats.totalMatches === 0 || savingCues || isTranslating}
                        onClick={() => {
                          const res = replaceInCues(
                            cues,
                            searchQuery,
                            replaceQuery,
                            replaceCaseSensitive,
                          );
                          if (res.changedIds.length === 0) {
                            onNotify('Không tìm thấy vị trí nào khớp để thay thế.');
                            return;
                          }
                          setLastReplaceUndo({
                            prevCues: cues,
                            changedIds: res.changedIds,
                          });
                          onReplaceCues(res.cues, res.changedIds, false, 'Thay thế hàng loạt');
                          onNotify(
                            `Đã thay ${res.totalReplacements} vị trí ở ${res.changedIds.length} dòng. Bấm "Lưu" để ghi lên server.`,
                          );
                        }}
                        className="shrink-0 rounded-lg bg-primary px-2.5 py-1 text-[10px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      >
                        Thay tất cả
                      </button>
                      <button
                        type="button"
                        aria-label="Đóng thanh thay thế"
                        onClick={() => setShowReplaceBar(false)}
                        className="h-6 w-6 rounded-lg bg-surface-high text-on-surface-variant hover:text-on-surface inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-on-surface-variant">
                      <span>
                        {searchQuery
                          ? matchStats.totalMatches > 0
                            ? `Khớp ${matchStats.totalMatches} vị trí ở ${matchStats.matchedCues} dòng tiếng Việt`
                            : 'Không khớp dòng tiếng Việt nào'
                          : 'Nhập từ cần tìm ở ô Tìm phía trên'}
                      </span>
                      {lastReplaceUndo ? (
                        <button
                          type="button"
                          onClick={() => {
                            onReplaceCues(
                              lastReplaceUndo.prevCues,
                              lastReplaceUndo.changedIds,
                            );
                            setLastReplaceUndo(null);
                            onNotify('Đã hoàn tác lần thay thế vừa rồi.');
                          }}
                          className="inline-flex items-center gap-1 text-primary font-semibold hover:underline cursor-pointer"
                        >
                          <Undo2 className="h-2.5 w-2.5" />
                          Hoàn tác thay thế
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })() : null}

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
                    const isDisabled = Boolean(cue.disabled);
                    const isPlayingHere =
                      !isDisabled && playing && activePlaybackCueId === cue.id;
                    const isSelected = focusedCue?.id === cue.id;
                    const cueIssues = isDisabled
                      ? []
                      : issuesByCueId.get(cue.id) ?? [];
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
                          isDisabled
                            ? isSelected
                              ? 'opacity-65 bg-surface-lowest border-dashed border-primary/50'
                              : 'opacity-55 bg-surface-lowest/70 border-dashed border-outline-variant/60 hover:opacity-80'
                            : isPlayingHere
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
                                isDisabled
                                  ? 'bg-surface-high text-on-surface-variant line-through'
                                  : isSelected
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
                            {isDisabled ? (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-surface-highest px-1.5 py-0 text-[10px] font-semibold text-on-surface-variant">
                                Bỏ qua
                              </span>
                            ) : null}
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
                            {hasDubbingTrack && !isDisabled ? (
                              <button
                                type="button"
                                aria-label={`Tạo lại giọng AI dòng ${cue.id}`}
                                title={
                                  staleDubbingCueIds.has(cue.id)
                                    ? 'Lời thoại vừa đổi — bấm để tạo lại giọng AI dòng này'
                                    : overflowCueIds.has(cue.id)
                                      ? 'Giọng AI hơi dài so với mốc giờ — rút gọn chữ rồi tạo lại'
                                      : 'Tạo lại giọng AI riêng dòng này'
                                }
                                disabled={
                                  dubGenerating ||
                                  regeneratingCueId === cue.id ||
                                  !cue.vi?.trim()
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedCueId(cue.id);
                                  void handleRegenerateSingleCue(cue);
                                }}
                                className={`h-6 w-6 rounded-full inline-flex items-center justify-center cursor-pointer disabled:opacity-40 ${
                                  staleDubbingCueIds.has(cue.id)
                                    ? 'bg-sky-accent/20 text-sky-accent hover:bg-sky-accent/30'
                                    : overflowCueIds.has(cue.id)
                                      ? 'bg-warning/20 text-warning hover:bg-warning/30'
                                      : 'bg-surface-container text-on-surface-variant hover:text-coral'
                                }`}
                              >
                                {regeneratingCueId === cue.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Mic className="h-3 w-3" />
                                )}
                              </button>
                            ) : null}

                            {!isDisabled ? (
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
                            ) : null}

                            <button
                              type="button"
                              aria-label={
                                isDisabled
                                  ? `Bật lại dòng phụ đề ${cue.id}`
                                  : `Vô hiệu hóa dòng phụ đề ${cue.id}`
                              }
                              title={
                                isDisabled
                                  ? 'Bật lại dòng sub này (hiển thị & lồng tiếng trở lại)'
                                  : 'Vô hiệu hóa / bỏ qua dòng sub này (không hiện & không lồng tiếng)'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleCueDisabled(cue.id);
                              }}
                              className={`h-6 w-6 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                                isDisabled
                                  ? 'bg-surface-highest text-on-surface hover:text-primary'
                                  : 'bg-surface-container text-on-surface-variant hover:text-coral'
                              }`}
                            >
                              {isDisabled ? (
                                <EyeOff className="h-3 w-3" />
                              ) : (
                                <Eye className="h-3 w-3" />
                              )}
                            </button>

                            <button
                              type="button"
                              aria-label={
                                segmentPlayCueId === cue.id && playing
                                  ? `Dừng phát đoạn dòng ${cue.id}`
                                  : `Nghe thử đoạn dòng ${cue.id}`
                              }
                              title={
                                segmentPlayCueId === cue.id && playing
                                  ? 'Đang phát đoạn này — bấm để dừng'
                                  : 'Phát đúng đoạn video của dòng sub này rồi tự dừng'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlaySingleCue(cue);
                              }}
                              className={`h-6 w-6 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                                segmentPlayCueId === cue.id && playing
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-surface-container text-on-surface-variant hover:text-primary'
                              }`}
                            >
                              {segmentPlayCueId === cue.id && playing ? (
                                <Square className="h-2.5 w-2.5 fill-current" />
                              ) : (
                                <Volume2 className="h-3 w-3" />
                              )}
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
                          className={`w-full resize-none overflow-hidden rounded-lg px-2 py-1 text-[13px] leading-snug placeholder:text-on-surface-variant/50 transition-colors focus:outline-none ${
                            isDisabled
                              ? 'line-through text-on-surface-variant/75 bg-transparent border border-transparent'
                              : isSelected
                                ? 'text-on-surface bg-surface-lowest border border-outline-variant focus:border-primary/70'
                                : 'text-on-surface bg-transparent border border-transparent hover:bg-surface-lowest/60 focus:bg-surface-lowest focus:border-primary/70'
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
          style={
            theaterMode
              ? undefined
              : { ['--mobile-video-h' as string]: `${mobileVideoDvh}dvh` }
          }
          className={
            theaterMode
              ? 'fixed inset-0 z-50 bg-black/95 backdrop-blur-sm p-3 sm:p-6 pb-safe flex flex-col justify-between gap-2.5 sm:gap-3'
              : 'order-1 lg:order-none h-[var(--mobile-video-h)] min-h-[210px] max-h-[65dvh] shrink-0 lg:h-auto lg:min-h-0 lg:max-h-none lg:flex-1 min-w-0 lg:min-w-[260px] overflow-hidden rounded-xl bg-surface-low border border-outline-variant/60 p-1.5 lg:p-2.5 flex flex-col justify-between gap-1 lg:gap-2'
          }
        >
          {/* Top Stage Bar */}
          <div className="flex items-center justify-between gap-1.5 lg:gap-2 shrink-0 overflow-x-auto no-scrollbar lg:flex-wrap lg:overflow-visible">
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
              <div className="inline-flex items-center gap-0.5 p-0.5 lg:p-1 rounded-full bg-surface-container shrink-0">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateVideoEdit({ aspectRatio: opt.value })}
                    className={`px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-full font-mono text-[10px] lg:text-[11px] font-medium transition-colors cursor-pointer ${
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

            <div className="flex items-center gap-1 lg:gap-1.5 shrink-0">
              {!theaterMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowSafeZone((prev) => !prev)}
                    title="Khung an toàn TikTok / Shorts"
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 lg:px-2.5 text-[10px] lg:text-[11px] font-semibold transition-colors cursor-pointer ${
                      showSafeZone
                        ? 'bg-sky-accent/20 text-sky-accent ring-1 ring-sky-accent/50'
                        : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5 text-sky-accent" />
                    <span className="hidden sm:inline">Safe Zone</span>
                  </button>

                  <button
                    type="button"
                    disabled={!activeVideoFile}
                    onClick={() => {
                      setRangeAsrKey((k) => k + 1);
                      setRangeAsrOpen(true);
                    }}
                    title="Quét bù giọng nói (Whisper Large v3 / Gemini Audio) cho đoạn bị sót phụ đề"
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 lg:px-2.5 text-[10px] lg:text-[11px] font-semibold disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer ${
                      cues.length > 0 && (cues[0]?.startMs ?? 0) >= 3_000
                        ? 'bg-primary/15 text-primary ring-1 ring-primary/40 hover:bg-primary/25'
                        : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                    }`}
                  >
                    <AudioLines className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">Bù giọng</span>
                    <span className="sm:hidden">ASR</span>
                  </button>

                  <button
                    type="button"
                    disabled={!activeVideoFile}
                    onClick={() => setOcrOpen(true)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-1 lg:px-2.5 text-[10px] lg:text-[11px] font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ScanText className="h-3.5 w-3.5" />
                    OCR
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={() => setTheaterMode((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-1 lg:px-2.5 text-[10px] lg:text-[11px] font-semibold transition-colors cursor-pointer ${
                  theaterMode
                    ? 'bg-primary text-primary-foreground hover:opacity-90'
                    : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                }`}
                title={theaterMode ? 'Thu nhỏ về Studio (Esc)' : 'Phóng to xem trước thành quả'}
              >
                {theaterMode ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span>Thu nhỏ</span>
                    <span className="hidden sm:inline">(Esc)</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">Xem lớn</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Video Frame Stage */}
          <div className="flex-1 min-h-0 overflow-hidden rounded-xl bg-surface-lowest border border-outline-variant/60 p-0.5 lg:p-2 flex flex-col items-center justify-center gap-1 lg:gap-1.5">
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
              {/* Optional CapCut-style Blurred Video Background Fill */}
              {useBlurredBgPreview ? (
                <canvas
                  ref={bgBlurCanvasRef}
                  width={180}
                  height={180}
                  aria-hidden="true"
                  style={{
                    filter:
                      videoCssFilter !== 'none'
                        ? `${videoCssFilter} blur(22px) brightness(0.75)`
                        : 'blur(22px) brightness(0.75)',
                  }}
                  className="pointer-events-none absolute inset-0 z-0 h-full w-full scale-110 object-cover"
                />
              ) : null}

              {activeVideoFile && videoUrl ? (
                <div
                  style={{
                    aspectRatio: `${videoMeta.width} / ${videoMeta.height}`,
                  }}
                  className="relative z-[1] max-h-full max-w-full overflow-hidden flex items-center justify-center"
                >
                  <video
                    ref={(el) => {
                      videoRef.current = el;
                      setVideoElement(el);
                    }}
                    src={videoUrl}
                    style={{
                      filter:
                        videoCssFilter === 'none' ? undefined : videoCssFilter,
                      transform: videoTransform,
                      transformOrigin: 'center center',
                    }}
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
                    const sec = e.currentTarget.currentTime;
                    const ms = Math.round(sec * 1000);
                    setCurrentTimeMs(ms);

                    const dubEl = dubAudioRef.current;
                    if (
                      dubEl &&
                      dubbing.enabled &&
                      dubMasterUrl &&
                      !e.currentTarget.paused &&
                      Number.isFinite(dubEl.duration) &&
                      sec < dubEl.duration &&
                      Math.abs(dubEl.currentTime - sec) > 0.18
                    ) {
                      dubEl.currentTime = sec;
                    }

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
                    const dubEl = dubAudioRef.current;
                    const videoEl = videoRef.current;
                    if (dubEl && videoEl && dubbing.enabled && dubMasterUrl) {
                      dubEl.currentTime = videoEl.currentTime;
                      void dubEl.play().catch(() => {});
                    }
                  }}
                  onPause={() => {
                    setPlaying(false);
                    clearSegmentPlay();
                    dubAudioRef.current?.pause();
                  }}
                  onEnded={() => {
                    setPlaying(false);
                    dubAudioRef.current?.pause();
                  }}
                  onError={() => {
                    setPlaying(false);
                    setPlaybackError(
                      'Trình duyệt không đọc được nguồn video. Hãy thử chọn lại MP4 (H.264/AAC).',
                    );
                  }}
                />
                </div>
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
                      : 'absolute z-10 cursor-move touch-none rounded border border-dashed border-sky-accent/90'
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

              {/* Live Fade-in / Fade-out preview overlay */}
              {stageFadeOverlayOpacity > 0.005 ? (
                <div
                  aria-hidden="true"
                  style={{ opacity: stageFadeOverlayOpacity }}
                  className="pointer-events-none absolute inset-0 z-[25] bg-black"
                />
              ) : null}

              {/* CapCut-style Magnetic Center Alignment Guides (shown only while snapped during drag) */}
              {!theaterMode && snapGuides.vertical ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-30 w-0 border-l border-dashed border-sky-accent/85"
                />
              ) : null}
              {!theaterMode && snapGuides.horizontal ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-30 h-0 border-t border-dashed border-sky-accent/85"
                />
              ) : null}
              {!theaterMode && snapGuides.vertical && snapGuides.horizontal ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 h-1.5 w-1.5 rounded-full bg-sky-accent/90"
                />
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
                  className="absolute z-15 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none select-none"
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
                  className="absolute z-30 flex -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white/90 opacity-75 lg:opacity-0 ring-1 ring-white/40 transition-opacity hover:opacity-100 active:cursor-grabbing"
                  title="Kéo để di chuyển vị trí phụ đề"
                >
                  <Move className="h-2.5 w-2.5" />
                  Kéo sub
                </button>
              ) : null}
            </div>

            {activeVideoFile && !theaterMode ? (
              <div className="hidden lg:flex items-center justify-between w-full px-1 text-[11px] text-on-surface-variant">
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
          <div className="rounded-xl bg-surface-container px-2 py-1 lg:px-3 lg:py-2 flex items-center justify-between gap-1.5 lg:gap-2 shrink-0">
            <div className="flex items-center gap-1 lg:gap-1.5">
              <button
                type="button"
                aria-label="Lùi về dòng trước"
                onClick={() => handleJumpCue(-1)}
                className="h-7 w-7 lg:h-8 lg:w-8 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest inline-flex items-center justify-center cursor-pointer"
              >
                <SkipBack className="h-3.5 w-3.5 lg:h-4 lg:w-4" />
              </button>

              <button
                type="button"
                aria-label={playing ? 'Tạm dừng' : 'Phát'}
                disabled={!videoUrl}
                onClick={() => void handleTogglePlay()}
                className="h-8 w-8 lg:h-9 lg:w-9 rounded-full bg-primary text-primary-foreground inline-flex items-center justify-center hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {playing ? (
                  <Pause className="h-3.5 w-3.5 lg:h-4 lg:w-4 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 lg:h-4 lg:w-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                aria-label="Sang dòng kế"
                onClick={() => handleJumpCue(1)}
                className="h-7 w-7 lg:h-8 lg:w-8 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest inline-flex items-center justify-center cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5 lg:h-4 lg:w-4" />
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

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-mono text-[10px] sm:text-xs text-on-surface tabular-nums">
                {msToSrtTime(currentTimeMs).replace(',', '.')} /{' '}
                {msToSrtTime(videoMeta.durationMs).replace(',', '.')}
              </span>

              {!theaterMode ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileTimelineOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        window.setTimeout(() => {
                          window.dispatchEvent(new Event('resize'));
                        }, 50);
                      }
                      return next;
                    });
                  }}
                  aria-expanded={mobileTimelineOpen}
                  aria-label={mobileTimelineOpen ? 'Thu gọn timeline' : 'Mở timeline'}
                  className={`lg:hidden inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                    mobileTimelineOpen
                      ? 'bg-primary/15 text-primary ring-1 ring-primary/40'
                      : 'bg-surface-high text-on-surface-variant'
                  }`}
                >
                  <AudioWaveform className="h-3 w-3" />
                  {mobileTimelineOpen ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronUp className="h-3 w-3" />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        </main>

        {/* MOBILE VERTICAL RESIZE HANDLE (drag up/down to resize video stage; double-tap to reset) */}
        {!theaterMode ? (
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Kéo lên xuống để phóng to hoặc thu nhỏ khung video"
            title="Kéo lên xuống để chỉnh kích thước khung video (chạm đúp đặt lại mặc định)"
            onPointerDown={(e) => {
              e.preventDefault();
              mobileSplitDragRef.current = {
                startY: e.clientY,
                startDvh: mobileVideoDvh,
              };
              document.body.style.userSelect = 'none';
            }}
            onDoubleClick={() => setMobileVideoDvh(DEFAULT_MOBILE_VIDEO_DVH)}
            className="order-2 lg:hidden h-3 -my-1 shrink-0 flex items-center justify-center touch-none cursor-row-resize select-none group"
          >
            <div className="h-1 w-12 rounded-full bg-outline-variant/85 group-active:bg-primary group-active:w-16 transition-all" />
          </div>
        ) : null}

        {/* RIGHT COLUMN (Inspector) */}
        <aside
          className={`${
            !showLeftOnMobile ? 'flex flex-1 order-3 lg:order-none' : 'hidden'
          } lg:flex lg:flex-none lg:w-[290px] xl:w-[310px] shrink-0 lg:ml-2.5 min-h-0 overflow-hidden rounded-xl bg-surface-low border border-outline-variant/60 p-2 lg:p-2.5 flex-col gap-2`}
        >
          {/* 5-Tab Header (Desktop only; mobile switches directly via sticky bottom CapCut bar) */}
          <div
            role="tablist"
            aria-label="Công cụ chuyên sâu"
            className="hidden lg:grid grid-cols-5 gap-0.5 p-1 rounded-xl bg-surface-container"
          >
            {(
              [
                ['preset', 'Preset', Sparkles],
                ['blur', 'Che sub', Blend],
                ['style', 'Kiểu chữ', Type],
                ['effects', 'Hiệu ứng', Palette],
                ['voice', 'Giọng', Mic],
              ] as Array<[InspectorTab, string, typeof Sparkles]>
            ).map(([key, label, Icon]) => {
              const active = inspectorTab === key;
              return (
                <button
                  key={key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    setInspectorTab(key);
                    setMobileTab(key);
                  }}
                  className={`flex flex-col items-center gap-1 py-1.5 px-0.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-surface-highest text-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-full">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Mobile active panel title + Reset style quick action */}
          <div className="flex items-center justify-between lg:justify-end px-0.5">
            <span className="lg:hidden font-heading text-xs font-bold text-on-surface">
              {activeMobileInspectorMeta?.title ?? 'Công cụ'}
            </span>
            <button
              type="button"
              aria-label="Khôi phục style mặc định"
              title="Đặt lại kiểu chữ & hiệu ứng mặc định"
              onClick={resetStyle}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-high transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Đặt lại mặc định
            </button>
          </div>

          {/* Inspector Content */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-3 pb-2">
            {inspectorTab === 'preset' ? (
              <div className="space-y-3.5">
                {/* Channel Brand Kit / Saved Templates */}
                <div className="space-y-2 pb-3 border-b border-outline-variant/60">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-heading text-sm font-bold text-on-surface inline-flex items-center gap-1.5">
                      <Bookmark className="h-3.5 w-3.5 text-primary" />
                      Mẫu kênh
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowSaveTemplate((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-full bg-primary-container text-on-primary-container px-2.5 py-0.5 text-[10px] font-semibold hover:opacity-90 cursor-pointer"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      Lưu mẫu
                    </button>
                  </div>

                  {showSaveTemplate ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="Vd: Kênh Shorts Kiến thức..."
                        value={templateNameDraft}
                        onChange={(e) => setTemplateNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && templateNameDraft.trim()) {
                            e.preventDefault();
                            void handleSaveChannelTemplate();
                          }
                        }}
                        className="flex-1 min-w-0 rounded-lg bg-surface-lowest px-2.5 py-1.5 text-[11px] text-on-surface placeholder:text-on-surface-variant/60 border border-outline-variant focus:outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={!templateNameDraft.trim()}
                        onClick={() => void handleSaveChannelTemplate()}
                        className="shrink-0 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      >
                        Lưu
                      </button>
                    </div>
                  ) : null}

                  {channelTemplates.length === 0 ? (
                    <p className="text-[11px] leading-snug text-on-surface-variant">
                      Lưu bộ kiểu chữ, hộp che, logo &amp; giọng lồng tiếng để áp dụng 1 chạm cho các video sau.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {channelTemplates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className="flex items-center gap-1 rounded-xl bg-surface-container hover:bg-surface-high transition-colors pr-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => handleApplyChannelTemplate(tpl)}
                            className="flex-1 min-w-0 px-3 py-2 text-left cursor-pointer"
                          >
                            <p className="text-xs font-semibold text-on-surface truncate">
                              {tpl.name}
                            </p>
                            <p className="text-[10px] text-on-surface-variant truncate">
                              {tpl.snapshot.videoEdit.aspectRatio}
                              {tpl.snapshot.dubbing?.enabled ? ' · AI Voice' : ''}
                              {tpl.logoFile ? ' · Logo' : ''}
                            </p>
                          </button>
                          <button
                            type="button"
                            aria-label={`Xóa mẫu ${tpl.name}`}
                            onClick={() =>
                              void handleDeleteChannelTemplate(tpl.id, tpl.name)
                            }
                            className="h-6 w-6 rounded-full text-on-surface-variant hover:text-coral hover:bg-surface-highest inline-flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Built-in 1-Click Style Presets */}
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

            {inspectorTab === 'effects' ? (
              <div className="space-y-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-heading text-sm font-bold text-on-surface inline-flex items-center gap-1.5">
                    <Palette className="h-3.5 w-3.5 text-primary" />
                    Hiệu ứng &amp; Bộ lọc màu
                  </h3>
                  {(videoEdit.backgroundMode === 'blur' ||
                    videoEdit.flipHorizontal ||
                    (videoEdit.zoom ?? 1) > 1.005 ||
                    videoEdit.fadeInOut ||
                    videoCssFilter !== 'none') ? (
                    <button
                      type="button"
                      onClick={() =>
                        updateVideoEdit({
                          backgroundMode: 'black',
                          flipHorizontal: false,
                          zoom: 1,
                          colorPreset: 'original',
                          brightness: 1,
                          contrast: 1,
                          saturation: 1,
                          fadeInOut: false,
                        })
                      }
                      className="text-[10px] text-primary hover:underline cursor-pointer"
                    >
                      Đặt lại
                    </button>
                  ) : null}
                </div>

                {/* Background fill for 9:16 / 1:1 / 16:9 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-on-surface-variant">Nền viền khung</span>
                    {videoEdit.aspectRatio === 'original' ? (
                      <span className="text-[9px] text-on-surface-variant/70">
                        Đổi tỷ lệ 9:16 / 1:1 để thấy rõ
                      </span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['black', 'Nền đen'],
                        ['blur', 'Nền mờ (CapCut)'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateVideoEdit({ backgroundMode: mode })}
                        className={`rounded-full py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          (videoEdit.backgroundMode ?? 'black') === mode
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-surface-high text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Flip Horizontal + Fade-in/out */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateVideoEdit({
                        flipHorizontal: !videoEdit.flipHorizontal,
                      })
                    }
                    className={`inline-flex items-center justify-center gap-1 rounded-full py-1.5 px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                      videoEdit.flipHorizontal
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5 shrink-0" />
                    Lật ngang
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateVideoEdit({ fadeInOut: !videoEdit.fadeInOut })
                    }
                    className={`inline-flex items-center justify-center gap-1 rounded-full py-1.5 px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                      videoEdit.fadeInOut
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-high text-on-surface-variant hover:text-on-surface'
                    }`}
                    title="Hiệu ứng hiện dần / mờ dần 0.5 giây ở đầu và cuối video"
                  >
                    Fade đầu/cuối
                  </button>
                </div>

                {/* Light Zoom */}
                <label className="block space-y-1">
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Zoom khung hình</span>
                    <span className="font-mono text-primary tabular-nums">
                      {Math.round(videoZoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={1.25}
                    step={0.01}
                    value={videoZoom}
                    onChange={(e) =>
                      updateVideoEdit({ zoom: Number(e.target.value) })
                    }
                    className="w-full accent-primary"
                  />
                </label>

                {/* 1-Click Color Presets */}
                <div className="pt-2 border-t border-outline-variant/60 space-y-1.5">
                  <span className="block text-[11px] font-semibold text-on-surface">
                    Bộ lọc màu nhanh
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {VIDEO_COLOR_PRESETS.map((preset) => {
                      const active =
                        (videoEdit.colorPreset ?? 'original') === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateVideoEdit({
                              colorPreset: preset.id,
                              brightness: preset.brightness,
                              contrast: preset.contrast,
                              saturation: preset.saturation,
                            })
                          }
                          className={`rounded-lg py-1.5 px-1.5 text-[10px] font-semibold transition-colors cursor-pointer truncate ${
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-surface-high text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3 Basic Color Sliders */}
                <div className="space-y-2.5 pt-1">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[11px] text-on-surface-variant">
                      <span>Độ sáng</span>
                      <span className="font-mono text-primary tabular-nums">
                        {Math.round((videoEdit.brightness ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={1.3}
                      step={0.02}
                      value={videoEdit.brightness ?? 1}
                      onChange={(e) =>
                        updateVideoEdit({
                          colorPreset: undefined,
                          brightness: Number(e.target.value),
                        })
                      }
                      className="w-full accent-primary"
                    />
                  </label>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[11px] text-on-surface-variant">
                      <span>Tương phản</span>
                      <span className="font-mono text-primary tabular-nums">
                        {Math.round((videoEdit.contrast ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={1.4}
                      step={0.02}
                      value={videoEdit.contrast ?? 1}
                      onChange={(e) =>
                        updateVideoEdit({
                          colorPreset: undefined,
                          contrast: Number(e.target.value),
                        })
                      }
                      className="w-full accent-primary"
                    />
                  </label>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[11px] text-on-surface-variant">
                      <span>Bão hòa màu</span>
                      <span className="font-mono text-primary tabular-nums">
                        {Math.round((videoEdit.saturation ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.6}
                      step={0.02}
                      value={videoEdit.saturation ?? 1}
                      onChange={(e) =>
                        updateVideoEdit({
                          colorPreset: undefined,
                          saturation: Number(e.target.value),
                        })
                      }
                      className="w-full accent-primary"
                    />
                  </label>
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
              <div className="space-y-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-heading text-sm font-bold text-on-surface">
                    Lồng tiếng AI
                  </h3>
                  <button
                    type="button"
                    onClick={() => updateDubbing({ enabled: !dubbing.enabled })}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      dubbing.enabled
                        ? 'bg-coral-container text-on-coral-container'
                        : 'bg-surface-high text-on-surface-variant'
                    }`}
                  >
                    {dubbing.enabled ? (
                      <>
                        <Mic className="h-3 w-3" /> Đang bật
                      </>
                    ) : (
                      <>
                        <VolumeX className="h-3 w-3" /> Đang tắt
                      </>
                    )}
                  </button>
                </div>

                {/* Free TTS Voice Preset */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-on-surface-variant">
                      Giọng đọc (Miễn phí · 0 token)
                    </span>
                  </div>
                  <Select
                    value={dubbing.voiceId}
                    onValueChange={(value) => {
                      if (!value) return;
                      const preset = DUBBING_VOICE_PRESETS.find((v) => v.id === value);
                      updateDubbing({
                        voiceId: value,
                        ...(preset
                          ? {
                              ratePercent: preset.defaultRatePercent,
                              pitchHz: preset.defaultPitchHz,
                            }
                          : {}),
                      });
                    }}
                  >
                    <SelectTrigger className="w-full h-8 rounded-lg border-0 bg-surface-high text-xs text-on-surface">
                      <SelectValue>
                        {DUBBING_VOICE_PRESETS.find((v) => v.id === dubbing.voiceId)
                          ?.label ?? DUBBING_VOICE_PRESETS[0]!.label}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const preferEnglish =
                          project.targetLanguage === 'en-US' ||
                          (project.targetLanguage === 'none' &&
                            project.sourceLanguage === 'en');
                        const ordered = [...DUBBING_VOICE_PRESETS].sort((a, b) => {
                          const aMatch =
                            (preferEnglish ? a.locale === 'en-US' : a.locale === 'vi-VN')
                              ? 0
                              : 1;
                          const bMatch =
                            (preferEnglish ? b.locale === 'en-US' : b.locale === 'vi-VN')
                              ? 0
                              : 1;
                          return aMatch - bMatch;
                        });
                        return ordered.map((preset) => (
                          <SelectItem key={preset.id} value={preset.id}>
                            [{preset.locale === 'en-US' ? 'US' : 'VI'}] {preset.label}
                          </SelectItem>
                        ));
                      })()}
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] leading-snug text-on-surface-variant">
                    {dubbing.voiceId.startsWith('google_')
                      ? 'Ổn định 100%, đồng nhất 1 giọng & giữ nguyên tông khi khớp nhịp.'
                      : 'Azure Speech / Edge-TTS đồng nhất 1 giọng, hỗ trợ cả Tiếng Việt & Anh-Mỹ (en-US).'}
                  </p>
                  {(() => {
                    const preferEnglish =
                      project.targetLanguage === 'en-US' ||
                      (project.targetLanguage === 'none' &&
                        project.sourceLanguage === 'en');
                    const selectedVoice = DUBBING_VOICE_PRESETS.find(
                      (v) => v.id === dubbing.voiceId,
                    );
                    if (preferEnglish && selectedVoice?.locale !== 'en-US') {
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            updateDubbing({
                              voiceId: 'en_us_jenny',
                              ratePercent: 0,
                              pitchHz: 0,
                            })
                          }
                          className="w-full rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-left text-[10px] font-medium text-primary hover:bg-primary/20 transition-colors cursor-pointer"
                        >
                          Dự án tiếng Anh-Mỹ — bấm để chuyển nhanh sang giọng <strong>Jenny (US)</strong>
                        </button>
                      );
                    }
                    return null;
                  })()}
                </div>

                {/* Rate & Pitch sliders */}
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <div className="flex justify-between">
                      <span className="text-on-surface-variant">Tốc độ</span>
                      <span className="font-mono text-primary tabular-nums">
                        {dubbing.ratePercent >= 0
                          ? `+${dubbing.ratePercent}%`
                          : `${dubbing.ratePercent}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={50}
                      step={5}
                      value={dubbing.ratePercent}
                      onChange={(e) =>
                        updateDubbing({ ratePercent: Number(e.target.value) })
                      }
                      className="w-full accent-primary"
                    />
                  </label>

                  <label
                    className={`block space-y-1 ${
                      dubbing.voiceId.startsWith('google_') ? 'opacity-45' : ''
                    }`}
                  >
                    <div className="flex justify-between">
                      <span className="text-on-surface-variant">Cao độ</span>
                      <span className="font-mono text-primary tabular-nums">
                        {dubbing.voiceId.startsWith('google_')
                          ? 'Mặc định'
                          : dubbing.pitchHz >= 0
                            ? `+${dubbing.pitchHz}Hz`
                            : `${dubbing.pitchHz}Hz`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-15}
                      max={15}
                      step={1}
                      disabled={dubbing.voiceId.startsWith('google_')}
                      value={dubbing.pitchHz}
                      onChange={(e) =>
                        updateDubbing({ pitchHz: Number(e.target.value) })
                      }
                      className="w-full accent-primary"
                    />
                  </label>
                </div>

                {/* Auto-Fit option */}
                <label className="flex items-start gap-2 rounded-xl bg-surface-container px-2.5 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dubbing.autoFit}
                    onChange={(e) => updateDubbing({ autoFit: e.target.checked })}
                    className="mt-0.5 h-3.5 w-3.5 rounded accent-primary shrink-0"
                  />
                  <span className="text-[11px] leading-snug text-on-surface">
                    Tự khớp nhịp mượt (không cắt chữ cuối · giữ nguyên tông giọng)
                  </span>
                </label>

                {/* Primary Generate / Cancel CTA */}
                <div className="space-y-2">
                  {dubGenerating ? (
                    <div className="space-y-1.5 rounded-xl bg-surface-container p-2.5 border border-coral/40">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-coral">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Đang tạo giọng ({dubProgress.done}/{dubProgress.total})
                        </span>
                        <button
                          type="button"
                          onClick={() => cancelDubbingJob(project._id)}
                          className="inline-flex items-center gap-0.5 rounded-full bg-surface-high px-2 py-0.5 text-[10px] font-semibold text-on-surface hover:bg-surface-highest cursor-pointer"
                        >
                          <X className="h-2.5 w-2.5" />
                          Hủy
                        </button>
                      </div>
                      <Progress
                        value={
                          dubProgress.total > 0
                            ? Math.round((dubProgress.done / dubProgress.total) * 100)
                            : 5
                        }
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={translatedCuesCount === 0}
                      onClick={handleGenerateAllDubbing}
                      className="w-full rounded-full bg-coral py-2 px-4 text-xs font-semibold text-[#400010] hover:opacity-90 disabled:opacity-45 cursor-pointer"
                    >
                      {hasDubbingTrack && staleDubbingCueIds.size > 0
                        ? `Cập nhật ${staleDubbingCueIds.size} dòng mới`
                        : hasDubbingTrack
                          ? `Ghép lại giọng AI (${translatedCuesCount} dòng)`
                          : `Tạo giọng đọc AI (${translatedCuesCount} dòng)`}
                    </button>
                  )}

                  {hasDubbingTrack ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-container px-2.5 py-1.5 text-[11px]">
                      <span className="text-on-surface-variant truncate inline-flex items-center gap-1">
                        {dubRecomposing ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin text-primary shrink-0" />
                            <span>Đang khớp tốc độ ({dubBaseSpeed.toFixed(2)}×)...</span>
                          </>
                        ) : (
                          <>
                            Đã tạo <strong className="text-primary">{dubPlan.length}</strong>/{translatedCuesCount} dòng · {dubBaseSpeed.toFixed(2)}×
                          </>
                        )}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={handleDownloadDubbingAudio}
                          title="Tải file audio lồng tiếng đã khớp mốc"
                          className="h-6 w-6 rounded-full bg-surface-high text-primary hover:bg-surface-highest inline-flex items-center justify-center cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleClearDubbing()}
                          title="Xóa track lồng tiếng AI"
                          className="h-6 w-6 rounded-full bg-surface-high text-on-surface-variant hover:text-coral inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {effectiveDubError ? (
                    <p className="rounded-lg border border-coral/40 bg-coral-container/40 px-2.5 py-1.5 text-[11px] text-on-coral-container">
                      {effectiveDubError}
                    </p>
                  ) : null}
                </div>

                {/* Audio Mixing & Ducking Controls */}
                <div className="border-t border-outline-variant/60 pt-3 space-y-3">
                  <div className="space-y-1.5">
                    <span className="block text-on-surface-variant">
                      Chế độ trộn âm thanh
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-surface-container">
                      {(
                        [
                          ['ducking', 'Tự hạ gốc'],
                          ['mix', 'Trộn nhẹ'],
                          ['replace', 'Tắt gốc'],
                        ] as Array<[DubbingAudioMode, string]>
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateDubbing({ audioMode: mode })}
                          className={`py-1 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                            dubbing.audioMode === mode
                              ? 'bg-primary text-primary-foreground'
                              : 'text-on-surface-variant hover:text-on-surface'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <div className="flex justify-between">
                      <span className="text-on-surface-variant">Âm lượng giọng AI</span>
                      <span className="font-mono text-primary tabular-nums">
                        {Math.round(dubbing.dubVolume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={dubbing.dubVolume}
                      onChange={(e) =>
                        updateDubbing({ dubVolume: Number(e.target.value) })
                      }
                      className="w-full accent-primary"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-on-surface-variant">
                        {dubbing.enabled && hasDubbingTrack
                          ? dubbing.audioMode === 'ducking'
                            ? 'Tiếng gốc khi AI đọc'
                            : 'Âm lượng tiếng gốc'
                          : 'Âm lượng video gốc'}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateVideoEdit({ muted: !videoEdit.muted })}
                        className="inline-flex items-center gap-1 rounded-full bg-surface-high px-2 py-0.5 text-[10px] font-semibold cursor-pointer"
                      >
                        {videoEdit.muted ||
                        (dubbing.enabled && dubbing.audioMode === 'replace') ? (
                          <>
                            <VolumeX className="h-3 w-3 text-coral" /> Tắt
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3 w-3 text-primary" />{' '}
                            {Math.round(
                              (dubbing.enabled && hasDubbingTrack
                                ? dubbing.originalVolume
                                : videoEdit.volume) * 100,
                            )}
                            %
                          </>
                        )}
                      </button>
                    </div>
                    {dubbing.enabled && hasDubbingTrack ? (
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={videoEdit.muted || dubbing.audioMode === 'replace'}
                        value={dubbing.originalVolume}
                        onChange={(e) =>
                          updateDubbing({ originalVolume: Number(e.target.value) })
                        }
                        className="w-full accent-primary"
                      />
                    ) : (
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
                    )}
                  </label>
                </div>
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
                onClick={handleDownloadDubbingAudio}
                disabled={cues.length === 0}
                className="rounded-lg bg-surface-high py-1.5 text-center font-mono text-xs text-primary hover:bg-surface-highest disabled:opacity-45 transition-colors cursor-pointer"
                title={
                  hasDubbingTrack
                    ? 'Tải file audio lồng tiếng đã khớp mốc thời gian (.WAV)'
                    : 'Mở tab Lồng tiếng để tạo giọng đọc AI'
                }
              >
                {hasDubbingTrack ? '.WAV' : 'VOICE'}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Hidden synchronized AI Dubbing audio element */}
      {dubMasterUrl ? (
        <audio
          ref={dubAudioRef}
          src={dubMasterUrl}
          preload="auto"
          className="hidden"
          onLoadedMetadata={(e) => {
            const v = videoRef.current;
            if (!v) return;
            if (
              Number.isFinite(e.currentTarget.duration) &&
              v.currentTime < e.currentTarget.duration
            ) {
              e.currentTarget.currentTime = v.currentTime;
            }
            if (!v.paused && dubbing.enabled) {
              void e.currentTarget.play().catch(() => {});
            }
          }}
        />
      ) : null}

      {/* BOTTOM FULL-WIDTH TIMELINE DOCK (always shown on Desktop, collapsible on Mobile) */}
      <div className={mobileTimelineOpen ? 'shrink-0' : 'hidden lg:block shrink-0'}>
      <WaveformTimeline
        videoElement={videoElement}
        videoUrl={videoUrl}
        cues={cues}
        activeCueId={focusedCue?.id ?? null}
        currentTimeMs={currentTimeMs}
        dubbingEnabled={dubbing.enabled}
        dubbingPlan={dubPlan}
        staleDubbingCueIds={staleDubbingCueIds}
        onSeekMs={handleSeekMs}
        canUndo={canUndo}
        canRedo={canRedo}
        undoLabel={undoLabel}
        redoLabel={redoLabel}
        onUndo={handleStudioUndo}
        onRedo={handleStudioRedo}
        onSelectCue={(id) => {
          setSelectedCueId(id);
          if (leftTab !== 'script') {
            setLeftTab('script');
          }
          setMobileTab('script');
          if (!filteredCues.some((c) => c.id === id)) {
            if (qaFilter !== 'all') setQaFilter('all');
            if (searchQuery) setSearchQuery('');
          }
          setTimelineScrollReq((prev) => ({
            cueId: id,
            seq: (prev?.seq ?? 0) + 1,
          }));
        }}
        onUpdateCueTiming={(cueId, startMs, endMs) => {
          onReplaceCues(
            updateCueTiming(cues, cueId, startMs, endMs),
            [cueId],
            false,
            `Kéo mốc thời gian #${cueId}`,
          );
        }}
        onSplitCue={(cueId, splitMs) => {
          const next = splitCueAtTime(cues, cueId, splitMs);
          onReplaceCues(
            next,
            next.map((c) => c.id),
            true,
            `Tách phụ đề #${cueId}`,
          );
        }}
        onMergeCue={(cueId) => {
          const next = mergeCueWithNext(cues, cueId);
          onReplaceCues(
            next,
            next.map((c) => c.id),
            true,
            `Gộp phụ đề #${cueId}`,
          );
        }}
        onAddCue={() => {
          const next = addCueAfter(cues, focusedCue?.id ?? null, currentTimeMs);
          onReplaceCues(
            next,
            next.map((c) => c.id),
            true,
            'Thêm dòng phụ đề',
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
            false,
            'Sửa chồng mốc thời gian',
          );
          onNotify(`Đã sửa ${fixedCount} đoạn chồng mốc. Nhớ bấm "Lưu" để ghi vào server.`);
        }}
      />
      </div>

      {/* CapCut-style Sticky Mobile Bottom 7-Tab Tool Switcher */}
      {!theaterMode ? (
        <nav
          aria-label="Công cụ Studio trên di động"
          className="lg:hidden shrink-0 border-t border-outline-variant/70 bg-surface-low/95 backdrop-blur-md px-1 pt-1 pb-safe"
        >
          <div className="grid grid-cols-7 gap-0.5">
            {MOBILE_STUDIO_TABS.map((item) => {
              const Icon = item.icon;
              const active = mobileTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSelectMobileTab(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 px-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-primary/15 text-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate max-w-full leading-none">
                    {item.label}
                  </span>
                  {item.id === 'script' && qaCounts.errors > 0 ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1.5 h-1.5 w-1.5 rounded-full bg-coral"
                    />
                  ) : null}
                  {item.id === 'voice' && hasDubbingTrack ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1.5 h-1.5 w-1.5 rounded-full bg-primary"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}

      {/* Dialogs */}
      <VideoBurnInDialog
        open={burnOpen}
        onOpenChange={setBurnOpen}
        projectId={project._id}
        videoFile={activeVideoFile}
        logoFile={logoFile}
        dubbingBlob={dubMasterBlob}
        dubbingConfig={dubbing}
        duckedIntervals={duckedIntervals}
        videoWidth={videoMeta.width}
        videoHeight={videoMeta.height}
        videoDurationMs={videoMeta.durationMs}
        projectTitle={project.title}
        cues={cues}
        style={style}
        blurBox={blurBox}
        videoEdit={videoEdit}
        overlay={overlay}
        geminiApiKey={geminiApiKey}
        initialYoutubeMetadata={project.youtubeMetadata ?? null}
        onYoutubeMetadataChange={onYoutubeMetadataChange}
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
            'Nhận diện phụ đề OCR',
          );
        }}
      />

      <RangeAsrDialog
        key={rangeAsrKey}
        open={rangeAsrOpen}
        onOpenChange={setRangeAsrOpen}
        projectId={project._id}
        videoFile={activeVideoFile}
        videoDurationMs={videoMeta.durationMs}
        currentTimeMs={currentTimeMs}
        cues={cues}
        sourceLanguage={project.sourceLanguage ?? 'zh'}
        groqApiKey={groqApiKey}
        geminiApiKey={geminiApiKey}
        onComplete={(nextCues, addedCount, modelLabel) => {
          onReplaceCues(
            nextCues,
            nextCues.map((c) => c.id),
            true,
            `Quét bù giọng ASR (+${addedCount} dòng)`,
          );
          onNotify(
            `Đã quét bù thêm +${addedCount} dòng phụ đề (${modelLabel}). Bấm "Dịch AI" nếu cần dịch các dòng mới.`,
          );
        }}
      />
    </div>
  );
}
