'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { apiClient } from '@/lib/api-client';
import { useExportManagerStore } from '@/lib/export-manager';
import {
  loadExportCacheForProject,
  type StoredExportCache,
} from '@/lib/local-media-store';
import {
  DUBBING_VOICE_PRESETS,
  resolveOutputDimensions,
  type BlurBoxConfig,
  type DubbingConfig,
  type FfmpegDuckedInterval,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from '@/lib/subtitle-style';
import {
  resolveExportDimensions,
  type ExportFpsMode,
  type ExportResolutionPreset,
} from '@/lib/export-render-helpers';
import {
  isWebCodecsSupported,
  resolveTargetBitrate,
} from '@/lib/webcodecs-exporter';
import type {
  SubtitleCue,
  YoutubeFormat,
  YoutubeMetadata,
  YoutubeTone,
} from '@/lib/types';
import { ThumbnailCreatorTab } from './thumbnail-creator-tab';

interface VideoBurnInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId?: string;
  videoFile: File | null;
  logoFile: File | null;
  dubbingBlob?: Blob | null;
  dubbingConfig?: DubbingConfig;
  duckedIntervals?: FfmpegDuckedInterval[];
  videoWidth: number;
  videoHeight: number;
  videoDurationMs?: number;
  projectTitle: string;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  geminiApiKey?: string;
  initialYoutubeMetadata?: YoutubeMetadata | null;
  onYoutubeMetadataChange?: (metadata: YoutubeMetadata) => void;
}

const YOUTUBE_TONE_OPTIONS: Array<{ id: YoutubeTone; label: string }> = [
  { id: 'curiosity', label: 'Tò mò / Kịch tính' },
  { id: 'storytelling', label: 'Kể chuyện / Review' },
  { id: 'educational', label: 'Kiến thức' },
  { id: 'entertainment', label: 'Giải trí' },
];

function formatEta(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}p ${String(rem).padStart(2, '0')}s`;
}

/**
 * Deterministic compact 64-bit hash (dual FNV-1a) for detecting any edit to
 * subtitles, style, cover box, video edit, overlay, or AI dubbing since the last export.
 */
function hashString64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function VideoBurnInDialog({
  open,
  onOpenChange,
  projectId,
  videoFile,
  logoFile,
  dubbingBlob,
  dubbingConfig,
  duckedIntervals,
  videoWidth,
  videoHeight,
  videoDurationMs,
  projectTitle,
  cues,
  style,
  blurBox,
  videoEdit,
  overlay,
  geminiApiKey,
  initialYoutubeMetadata,
  onYoutubeMetadataChange,
}: VideoBurnInDialogProps) {
  const cacheProjectKey = projectId || projectTitle || 'default';
  const webCodecsOk = isWebCodecsSupported();
  const [activeTab, setActiveTab] = useState<'export' | 'youtube' | 'thumbnail'>('export');
  const [fontFile, setFontFile] = useState<File | null>(null);
  const [engine, setEngine] = useState<'hybrid' | 'ffmpeg'>(() =>
    webCodecsOk ? 'hybrid' : 'ffmpeg',
  );
  const [quality, setQuality] = useState<'high' | 'balanced'>('high');
  const [resolution, setResolution] = useState<ExportResolutionPreset>('original');
  const [fpsMode, setFpsMode] = useState<ExportFpsMode>('auto30');
  const [localError, setLocalError] = useState<string | null>(null);
  const [cachedExport, setCachedExport] = useState<StoredExportCache | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);

  const activeJob = useExportManagerStore((s) => s.activeJob);
  const lastExportError = useExportManagerStore((s) => s.lastError);
  const completedSeq = useExportManagerStore(
    (s) => s.completedSeqByProject[cacheProjectKey] ?? 0,
  );
  const startBackgroundExport = useExportManagerStore((s) => s.startExport);
  const cancelBackgroundExport = useExportManagerStore((s) => s.cancelExport);
  const dismissExportError = useExportManagerStore((s) => s.dismissError);

  const isRunningThisProject = activeJob?.cacheProjectKey === cacheProjectKey;
  const isRunningOtherProject = Boolean(
    activeJob && activeJob.cacheProjectKey !== cacheProjectKey,
  );
  const running = isRunningThisProject;
  const stage = isRunningThisProject ? activeJob.stage : '';
  const progress = isRunningThisProject ? activeJob.progress : 0;
  const exportFps = isRunningThisProject ? activeJob.fps : undefined;
  const exportEtaSeconds = isRunningThisProject ? activeJob.etaSeconds : undefined;
  const error =
    localError ||
    (lastExportError?.cacheProjectKey === cacheProjectKey
      ? lastExportError.message
      : null);

  // YouTube SEO metadata state
  const outDims = resolveOutputDimensions(
    videoWidth,
    videoHeight,
    videoEdit.aspectRatio,
  );
  const defaultYtFormat: YoutubeFormat =
    videoEdit.aspectRatio === '9:16' || outDims.height > outDims.width
      ? 'shorts'
      : 'long';
  const [ytFormat, setYtFormat] = useState<YoutubeFormat>(
    initialYoutubeMetadata?.format ?? defaultYtFormat,
  );
  const [ytTone, setYtTone] = useState<YoutubeTone>(
    initialYoutubeMetadata?.tone ?? 'curiosity',
  );
  const [ytMeta, setYtMeta] = useState<YoutubeMetadata | null>(
    initialYoutubeMetadata ?? null,
  );
  const [ytDescriptionDraft, setYtDescriptionDraft] = useState<string>(
    initialYoutubeMetadata?.description ?? '',
  );
  const [selectedTitleIdx, setSelectedTitleIdx] = useState(0);
  const [ytGenerating, setYtGenerating] = useState(false);
  const [ytSavingEdit, setYtSavingEdit] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setYtMeta(initialYoutubeMetadata ?? null);
      setYtDescriptionDraft(initialYoutubeMetadata?.description ?? '');
      setSelectedTitleIdx(0);
      setYtError(null);
      if (initialYoutubeMetadata?.format) {
        setYtFormat(initialYoutubeMetadata.format);
      } else {
        setYtFormat(defaultYtFormat);
      }
      if (initialYoutubeMetadata?.tone) {
        setYtTone(initialYoutubeMetadata.tone);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [cacheProjectKey, initialYoutubeMetadata, defaultYtFormat]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      setYtError('Trình duyệt không cho phép copy tự động, hãy bôi đen và nhấn Ctrl+C.');
    }
  };

  const handleGenerateYoutubeMetadata = async () => {
    if (!projectId) {
      setYtError('Cần mở dự án đã lưu để tạo tiêu đề & mô tả YouTube.');
      return;
    }
    setYtGenerating(true);
    setYtError(null);
    try {
      const { youtubeMetadata } = await apiClient.generateYoutubeMetadata(
        projectId,
        { format: ytFormat, tone: ytTone },
        geminiApiKey,
      );
      setYtMeta(youtubeMetadata);
      setYtDescriptionDraft(youtubeMetadata.description);
      setSelectedTitleIdx(0);
      onYoutubeMetadataChange?.(youtubeMetadata);
    } catch (err: unknown) {
      setYtError(
        err instanceof Error
          ? err.message
          : 'Không tạo được tiêu đề & mô tả YouTube.',
      );
    } finally {
      setYtGenerating(false);
    }
  };

  const handleSaveEditedDescription = async () => {
    if (!projectId || !ytMeta) return;
    setYtSavingEdit(true);
    setYtError(null);
    try {
      const updatedMeta: YoutubeMetadata = {
        ...ytMeta,
        description: ytDescriptionDraft.trim(),
      };
      await apiClient.updateProjectMeta(projectId, {
        youtubeMetadata: updatedMeta,
      });
      setYtMeta(updatedMeta);
      onYoutubeMetadataChange?.(updatedMeta);
      setCopiedKey('saved-desc');
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === 'saved-desc' ? null : prev));
      }, 1800);
    } catch (err: unknown) {
      setYtError(
        err instanceof Error ? err.message : 'Lưu mô tả thất bại.',
      );
    } finally {
      setYtSavingEdit(false);
    }
  };

  const fullYoutubeDescription = useMemo(() => {
    if (!ytMeta) return '';
    const desc = ytDescriptionDraft.trim();
    const tagsLine = ytMeta.hashtags.join(' ');
    return [desc, tagsLine].filter(Boolean).join('\n\n');
  }, [ytMeta, ytDescriptionDraft]);

  const includeDubbing = Boolean(dubbingBlob && dubbingConfig?.enabled);
  const dubVoiceLabel =
    DUBBING_VOICE_PRESETS.find((v) => v.id === dubbingConfig?.voiceId)?.label ??
    'Edge-TTS';
  const dubModeLabel =
    dubbingConfig?.audioMode === 'replace'
      ? 'Thay tiếng gốc'
      : dubbingConfig?.audioMode === 'mix'
        ? 'Trộn tiếng gốc'
        : 'Tự hạ tiếng gốc';

  const safeFilename = `${projectTitle.replace(/[^\w\-. ]+/g, '_').trim() || 'video'}-subbed.mp4`;

  // Deterministic fingerprint of everything that influences the rendered MP4
  const currentProjectSignature = useMemo(() => {
    const payload = JSON.stringify({
      video: videoFile
        ? [videoFile.name, videoFile.size, videoFile.lastModified]
        : null,
      logo: logoFile
        ? [logoFile.name, logoFile.size, logoFile.lastModified]
        : null,
      font: fontFile
        ? [fontFile.name, fontFile.size, fontFile.lastModified]
        : null,
      dims: [videoWidth, videoHeight],
      title: projectTitle,
      cues: cues.map((c) => [
        c.id,
        c.startMs,
        c.endMs,
        c.vi ?? '',
        c.zh,
        Boolean(c.disabled),
      ]),
      style,
      blurBox,
      videoEdit,
      overlay,
      dubbing: includeDubbing
        ? {
            config: dubbingConfig,
            blobSize: dubbingBlob?.size ?? 0,
          }
        : null,
    });
    return hashString64(payload);
  }, [
    videoFile,
    logoFile,
    fontFile,
    videoWidth,
    videoHeight,
    projectTitle,
    cues,
    style,
    blurBox,
    videoEdit,
    overlay,
    includeDubbing,
    dubbingConfig,
    dubbingBlob,
  ]);

  // Clear stale preview immediately when switching to a different project
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCachedExport(null);
      setLocalError(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [cacheProjectKey]);

  // Load persisted last export for this project from IndexedDB (survives closing modal, background finish & F5)
  useEffect(() => {
    let cancelled = false;

    void loadExportCacheForProject(cacheProjectKey).then((stored) => {
      if (cancelled) return;
      setCachedExport(stored);
      if (stored) {
        setEngine(
          stored.engine === 'hybrid' && !webCodecsOk ? 'ffmpeg' : stored.engine,
        );
        setQuality(stored.quality);
        setResolution(stored.resolution ?? 'original');
        setFpsMode(stored.fpsMode ?? 'auto30');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [cacheProjectKey, webCodecsOk, completedSeq]);

  // Keep ObjectURL alive across modal close/reopen; revoke cleanly only when blob changes or unmounts
  useEffect(() => {
    const blob = cachedExport?.blob;
    if (!blob) {
      const timer = window.setTimeout(() => setOutputUrl(null), 0);
      return () => window.clearTimeout(timer);
    }
    const nextUrl = URL.createObjectURL(blob);
    const timer = window.setTimeout(() => setOutputUrl(nextUrl), 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(nextUrl);
    };
  }, [cachedExport?.blob]);

  const canDownscale720p = Math.min(outDims.width, outDims.height) > 720;
  const effectiveDims =
    engine === 'hybrid'
      ? resolveExportDimensions(outDims, canDownscale720p ? resolution : 'original')
      : outDims;
  const effectiveResolution: ExportResolutionPreset =
    engine === 'hybrid' && canDownscale720p ? resolution : 'original';

  const hasCachedExport = Boolean(cachedExport && outputUrl);
  const isProjectUnchanged = Boolean(
    cachedExport && cachedExport.signature === currentProjectSignature,
  );
  const isSameSettingsAsCached = Boolean(
    cachedExport &&
      cachedExport.engine === engine &&
      (engine === 'ffmpeg' ||
        (cachedExport.quality === quality &&
          (cachedExport.resolution ?? 'original') === effectiveResolution &&
          (cachedExport.fpsMode ?? 'auto30') === fpsMode)),
  );
  const isUpToDateFullExport =
    hasCachedExport &&
    isProjectUnchanged &&
    isSameSettingsAsCached &&
    !cachedExport?.isSample;
  const isUpToDateSampleExport =
    hasCachedExport &&
    isProjectUnchanged &&
    isSameSettingsAsCached &&
    Boolean(cachedExport?.isSample);
  const hasProjectChangesSinceExport = hasCachedExport && !isProjectUnchanged;

  const targetMbps = (
    resolveTargetBitrate(
      effectiveDims.width,
      effectiveDims.height,
      fpsMode === 'source' ? 60 : 30,
      quality,
    ) / 1_000_000
  ).toFixed(1);

  const handleClose = (next: boolean) => {
    onOpenChange(next);
  };

  const handleStartBurnIn = (sample10s: boolean = false) => {
    if (!videoFile) {
      setLocalError('Vui lòng chọn file video cục bộ trước khi xuất MP4.');
      return;
    }

    setLocalError(null);
    if (lastExportError?.cacheProjectKey === cacheProjectKey) {
      dismissExportError();
    }

    const result = startBackgroundExport({
      projectId,
      cacheProjectKey,
      projectTitle,
      filename: safeFilename,
      startSignature: currentProjectSignature,
      engine,
      quality,
      resolution: effectiveResolution,
      fpsMode,
      isSample: sample10s,
      videoFile,
      logoFile,
      fontFile,
      dubbingBlob: dubbingBlob ?? null,
      dubbingConfig,
      duckedIntervals,
      videoWidth,
      videoHeight,
      videoDurationMs,
      cues,
      style,
      blurBox,
      videoEdit,
      overlay,
    });

    if (!result.started && result.reason) {
      setLocalError(result.reason);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="shrink-0 px-4 sm:px-5 pt-3.5 sm:pt-4 pb-2.5 sm:pb-3 pr-11 border-b border-outline-variant/60 space-y-2.5">
          <div className="space-y-1">
            <DialogTitle className="flex items-center gap-2 text-base font-heading">
              <Film className="size-4.5 text-primary shrink-0" />
              Xuất Video &amp; Đăng YouTube
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {activeTab === 'export'
                ? `Áp dụng đồng bộ: Trim, tỷ lệ khung hình, âm lượng, che sub (${blurBox.mode === 'solid' ? 'Solid' : 'Blur'}), Logo/Tiêu đề và phụ đề Việt — xử lý 100% cục bộ.`
                : activeTab === 'youtube'
                  ? 'Tạo sẵn tiêu đề hút click, mô tả chuẩn SEO và bộ từ khóa từ kịch bản tiếng Việt để copy đăng YouTube ngay.'
                  : 'Chụp nhanh khung hình đẹp nhất từ video và đè tiêu đề nổi bật để tải ảnh bìa chuẩn YouTube / Shorts.'}
            </DialogDescription>
          </div>

          {/* 3-Tab Switcher inside Export Modal */}
          <div
            role="tablist"
            aria-label="Chức năng xuất bản"
            className="grid grid-cols-3 gap-1 p-1 rounded-full bg-surface-container"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'export'}
              onClick={() => setActiveTab('export')}
              className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-full py-1.5 px-1.5 sm:px-2.5 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'export'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Film className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Xuất MP4</span>
              {isUpToDateFullExport ? (
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    activeTab === 'export' ? 'bg-primary-foreground' : 'bg-primary'
                  }`}
                />
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'youtube'}
              onClick={() => setActiveTab('youtube')}
              className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-full py-1.5 px-1.5 sm:px-2.5 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'youtube'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">SEO YouTube</span>
              {ytMeta ? (
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    activeTab === 'youtube' ? 'bg-primary-foreground' : 'bg-primary'
                  }`}
                />
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'thumbnail'}
              onClick={() => setActiveTab('thumbnail')}
              className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-full py-1.5 px-1.5 sm:px-2.5 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'thumbnail'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Ảnh bìa</span>
            </button>
          </div>
        </DialogHeader>

        {activeTab === 'export' ? (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto timeline-scrollbar px-4 sm:px-5 py-3 sm:py-3.5 space-y-3.5 text-xs">
          <div className="rounded-xl border border-outline-variant bg-surface-container/70 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="truncate">
              <strong className="text-on-surface">Video:</strong>{' '}
              <span className="text-on-surface-variant">{videoFile?.name ?? 'Chưa chọn'}</span>
            </div>
            <div>
              <strong className="text-on-surface">Độ phân giải:</strong>{' '}
              <span className="font-mono text-primary">
                {effectiveDims.width}×{effectiveDims.height} ({videoEdit.aspectRatio})
              </span>
            </div>
            <div>
              <strong className="text-on-surface">Phụ đề:</strong>{' '}
              <span className="text-on-surface-variant">
                {cues.filter((c) => !c.disabled).length}/{cues.length} dòng
              </span> ·{' '}
              <strong className="text-on-surface">Che sub:</strong>{' '}
              <span className="text-on-surface-variant">
                {blurBox.enabled ? (blurBox.mode === 'solid' ? 'Hộp màu đặc' : 'Gaussian Blur') : 'Tắt'}
              </span>
            </div>
            <div>
              <strong className="text-on-surface">Âm thanh:</strong>{' '}
              <span className="text-on-surface-variant">
                {includeDubbing
                  ? `AI (${dubVoiceLabel.split('—')[0]?.trim()} · ${dubModeLabel})`
                  : videoEdit.muted
                    ? 'Tắt tiếng'
                    : `${Math.round(videoEdit.volume * 100)}%`}
              </span>{' '}
              · <strong className="text-on-surface">Logo:</strong>{' '}
              <span className="text-on-surface-variant">{logoFile ? logoFile.name : 'Không'}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="font-semibold text-on-surface">Chọn chế độ xuất</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={running || !webCodecsOk}
                onClick={() => setEngine('hybrid')}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  engine === 'hybrid'
                    ? 'border-primary bg-primary-container/50'
                    : 'border-outline-variant bg-surface-container hover:bg-surface-high'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-on-surface inline-flex items-center gap-1">
                    <Zap className="h-3.5 w-3.5 text-primary" />
                    Hybrid (GPU + Audio)
                  </span>
                  <span className="rounded-full bg-primary/20 text-primary px-2 py-0.5 text-[10px] font-semibold">
                    Khuyên dùng
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-on-surface-variant leading-snug">
                  WebCodecs GPU Worker giải mã &amp; mã hóa tuần tự ({targetMbps} Mbps) + ghép tiếng 1 lượt. Nhanh vượt trội cho cả video ngắn &amp; dài.
                </p>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => setEngine('ffmpeg')}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  engine === 'ffmpeg'
                    ? 'border-primary bg-primary-container/50'
                    : 'border-outline-variant bg-surface-container hover:bg-surface-high'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-on-surface">ffmpeg.wasm</span>
                  <span className="rounded-full bg-surface-highest text-on-surface-variant px-2 py-0.5 text-[10px] font-semibold">
                    Ổn định
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-on-surface-variant leading-snug">
                  Tương thích mọi trình duyệt, đã tối ưu <code className="font-mono">CRF 20</code> nét hơn &amp; <code className="font-mono">ultrafast</code>.
                </p>
              </button>
            </div>
          </div>

          {engine === 'hybrid' ? (
            <div className="space-y-2.5 rounded-xl bg-surface-container p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-on-surface-variant">Chất lượng hình ảnh</span>
                <div className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-full bg-surface-low">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setQuality('high')}
                    className={`rounded-full px-2.5 sm:px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                      quality === 'high'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Cao ({(resolveTargetBitrate(effectiveDims.width, effectiveDims.height, fpsMode === 'source' ? 60 : 30, 'high') / 1_000_000).toFixed(1)} Mbps)
                  </button>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setQuality('balanced')}
                    className={`rounded-full px-2.5 sm:px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                      quality === 'balanced'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Cân bằng ({(resolveTargetBitrate(effectiveDims.width, effectiveDims.height, fpsMode === 'source' ? 60 : 30, 'balanced') / 1_000_000).toFixed(1)} Mbps)
                  </button>
                </div>
              </div>

              {canDownscale720p ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Độ phân giải</span>
                  <div className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-full bg-surface-low">
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => setResolution('original')}
                      className={`rounded-full px-2.5 sm:px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                        resolution === 'original'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      Gốc ({outDims.width}×{outDims.height})
                    </button>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => setResolution('720p')}
                      className={`rounded-full px-2.5 sm:px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                        resolution === '720p'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      720p Nhanh
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-on-surface-variant">Khung hình</span>
                <div className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-full bg-surface-low">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setFpsMode('auto30')}
                    className={`rounded-full px-2.5 sm:px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                      fpsMode === 'auto30'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Tối đa 30 fps
                  </button>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setFpsMode('source')}
                    className={`rounded-full px-2.5 sm:px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                      fpsMode === 'source'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Giữ nguyên gốc
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="burn-font-input" className="font-medium text-muted-foreground">
                Font tiếng Việt tùy chọn (.ttf — mặc định dùng Be Vietnam Pro Bold)
              </label>
              <Input
                id="burn-font-input"
                type="file"
                accept=".ttf,.otf"
                disabled={running}
                onChange={(e) => setFontFile(e.target.files?.[0] ?? null)}
              />
            </div>
          )}

          {stage ? (
            <div className="rounded-xl border border-primary/35 bg-surface-container px-3 py-2.5 space-y-2">
              <div className="flex items-center gap-2.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                <span className="truncate text-[11px] font-medium text-on-surface flex-1">
                  {stage}
                </span>
                <Progress value={progress} className="w-28 shrink-0" />
                <span className="font-mono text-[11px] font-semibold text-primary tabular-nums shrink-0">
                  {progress}%
                </span>
              </div>
              {exportFps && exportFps > 0 ? (
                <div className="flex items-center justify-between text-[10px] font-mono text-primary/90">
                  <span>Tốc độ: {exportFps} fps</span>
                  {typeof exportEtaSeconds === 'number' && exportEtaSeconds > 0 ? (
                    <span>Còn khoảng ~{formatEta(exportEtaSeconds)}</span>
                  ) : null}
                </div>
              ) : null}
              <p className="text-[10px] text-on-surface-variant leading-relaxed">
                Bạn có thể bấm <strong>Ẩn xuống nền</strong> hoặc dấu <strong>×</strong> để sửa tiếp hoặc mở dự án khác — chạy trong Worker riêng nên không giảm tốc khi chuyển tab.
              </p>
            </div>
          ) : null}

          {isRunningOtherProject && activeJob ? (
            <div className="flex items-start gap-2 rounded-xl border border-sky-accent/40 bg-sky-accent/10 px-3 py-2 text-[11px] text-sky-accent">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 mt-0.5" />
              <span>
                Đang xuất ngầm <strong>&ldquo;{activeJob.projectTitle}&rdquo;</strong> ({activeJob.progress}%). Hệ thống chỉ xuất 1 video MP4 cùng lúc để tránh đầy RAM — vui lòng chờ xong hoặc hủy trong Thư viện dự án.
              </span>
            </div>
          ) : null}

          {hasProjectChangesSinceExport && !running ? (
            <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-warning">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                Dự án vừa có thay đổi mới so với bản xuất trước. Hãy bấm{' '}
                <strong>Xuất bản MP4 mới</strong> để cập nhật thành phẩm.
              </span>
            </div>
          ) : null}

          {hasCachedExport && cachedExport && outputUrl ? (
            <div
              className={`space-y-2 rounded-xl border bg-surface-lowest p-2.5 ${
                isProjectUnchanged
                  ? 'border-primary/45'
                  : 'border-outline-variant/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                    isProjectUnchanged ? 'text-primary' : 'text-on-surface-variant'
                  }`}
                >
                  {isProjectUnchanged ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : null}
                  {cachedExport.isSample
                    ? isProjectUnchanged
                      ? 'Bản thử 10s · Khớp bản lưu mới nhất'
                      : 'Bản thử 10s trước đó (đã có chỉnh sửa mới)'
                    : isProjectUnchanged
                      ? 'Xem trước thành phẩm MP4 · Khớp bản lưu mới nhất'
                      : 'Bản xuất trước đó (chưa gồm thay đổi mới)'}
                </span>
                <span className="font-mono text-[10px] text-on-surface-variant">
                  {cachedExport.engine === 'hybrid'
                    ? `Hybrid · ${cachedExport.quality === 'high' ? 'Cao' : 'Cân bằng'}${cachedExport.resolution === '720p' ? ' · 720p' : ''}`
                    : 'ffmpeg.wasm'}{' '}
                  · {(cachedExport.size / (1024 * 1024)).toFixed(1)} MB
                </span>
              </div>
              <video
                key={outputUrl}
                src={outputUrl}
                controls
                playsInline
                className="w-full max-h-[240px] rounded-lg bg-black"
              />
              {isUpToDateFullExport ? (
                <p className="px-1 text-[10px] text-on-surface-variant">
                  Dự án chưa có chỉnh sửa mới nên không cần xuất lại. Bạn có thể tải ngay hoặc đổi chế độ/chất lượng ở trên để xuất bản khác.
                </p>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <p className="rounded-lg border border-coral/40 bg-coral-container/40 px-3 py-2 text-on-coral-container">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-outline-variant/60 bg-muted/40 px-4 sm:px-5 py-2.5 sm:py-3 gap-2 flex-wrap sm:flex-nowrap">
          {running ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={cancelBackgroundExport}
                className="border-coral/40 text-coral hover:bg-coral-container/30"
              >
                <Square className="size-3" />
                Hủy xuất
              </Button>
              <Button
                type="button"
                onClick={() => handleClose(false)}
              >
                Ẩn xuống nền
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
              >
                Đóng
              </Button>
              {isUpToDateFullExport && outputUrl ? (
                <Button render={<a href={outputUrl} download={cachedExport?.filename ?? safeFilename} />}>
                  <Download className="size-3.5" />
                  Tải xuống
                </Button>
              ) : isUpToDateSampleExport && outputUrl ? (
                <>
                  <Button
                    variant="outline"
                    render={<a href={outputUrl} download={cachedExport?.filename ?? safeFilename} />}
                  >
                    <Download className="size-3.5" />
                    Tải bản thử 10s
                  </Button>
                  <Button
                    type="button"
                    disabled={isRunningOtherProject || !videoFile || cues.length === 0}
                    onClick={() => handleStartBurnIn(false)}
                  >
                    Xuất toàn bộ MP4
                  </Button>
                </>
              ) : (
                <>
                  {hasCachedExport && outputUrl ? (
                    <Button
                      variant="ghost"
                      render={<a href={outputUrl} download={cachedExport?.filename ?? safeFilename} />}
                    >
                      <Download className="size-3.5" />
                      Tải bản cũ
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isRunningOtherProject || !videoFile || cues.length === 0}
                    onClick={() => handleStartBurnIn(true)}
                  >
                    Xuất thử 10s
                  </Button>
                  <Button
                    type="button"
                    disabled={isRunningOtherProject || !videoFile || cues.length === 0}
                    onClick={() => handleStartBurnIn(false)}
                  >
                    {hasProjectChangesSinceExport
                      ? 'Xuất bản MP4 mới'
                      : hasCachedExport
                        ? 'Xuất theo chế độ mới'
                        : 'Bắt đầu xuất MP4'}
                  </Button>
                </>
              )}
            </>
          )}
        </DialogFooter>
          </>
        ) : activeTab === 'youtube' ? (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto timeline-scrollbar px-4 sm:px-5 py-3 sm:py-3.5 space-y-3.5 text-xs">
              {/* Format + Tone Controls */}
              <div className="rounded-xl border border-outline-variant bg-surface-container/70 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-on-surface">Định dạng đăng</span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-surface-low">
                    {(
                      [
                        ['shorts', 'YouTube Shorts'],
                        ['long', 'Video dài'],
                      ] as Array<[YoutubeFormat, string]>
                    ).map(([fmt, label]) => (
                      <button
                        key={fmt}
                        type="button"
                        disabled={ytGenerating}
                        onClick={() => setYtFormat(fmt)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          ytFormat === fmt
                            ? 'bg-primary text-primary-foreground'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block font-semibold text-on-surface">
                    Phong cách viết
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {YOUTUBE_TONE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={ytGenerating}
                        onClick={() => setYtTone(opt.id)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          ytTone === opt.id
                            ? 'bg-primary-container text-on-primary-container border border-primary/50'
                            : 'bg-surface-high text-on-surface-variant hover:text-on-surface border border-transparent'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={ytGenerating || cues.length === 0 || !projectId}
                  onClick={() => void handleGenerateYoutubeMetadata()}
                  className="w-full"
                >
                  {ytGenerating ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Đang tạo tiêu đề &amp; mô tả bằng AI...
                    </>
                  ) : ytMeta ? (
                    <>
                      <RefreshCw className="size-3.5" />
                      Tạo lại gợi ý mới
                    </>
                  ) : (
                    <>
                      <Sparkles className="size-3.5" />
                      Tạo tiêu đề &amp; mô tả YouTube
                    </>
                  )}
                </Button>
              </div>

              {ytError ? (
                <p className="rounded-lg border border-coral/40 bg-coral-container/40 px-3 py-2 text-on-coral-container">
                  {ytError}
                </p>
              ) : null}

              {ytMeta ? (
                <div className="space-y-3.5">
                  {/* Title suggestions */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-on-surface">
                        Gợi ý Tiêu đề ({ytMeta.titles.length})
                      </span>
                      <span className="text-[10px] text-on-surface-variant">
                        Chọn 1 dòng để dùng cho nút Copy trọn bộ
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {ytMeta.titles.map((title, idx) => {
                        const selected = idx === selectedTitleIdx;
                        const copyKey = `title-${idx}`;
                        const isCopied = copiedKey === copyKey;
                        return (
                          <div
                            key={copyKey}
                            onClick={() => setSelectedTitleIdx(idx)}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors cursor-pointer ${
                              selected
                                ? 'border-primary/60 bg-primary-container/30'
                                : 'border-outline-variant bg-surface-container/60 hover:bg-surface-high/60'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-xs font-medium text-on-surface leading-snug">
                                {title}
                              </p>
                              <span
                                className={`font-mono text-[10px] ${
                                  title.length > 75
                                    ? 'text-warning'
                                    : 'text-on-surface-variant'
                                }`}
                              >
                                {title.length}/70 ký tự
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void copyText(copyKey, title);
                              }}
                              className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                isCopied
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3" /> Đã copy
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" /> Copy
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Description editor + copy */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-on-surface">
                        Mô tả chuẩn SEO (kèm Hashtags khi copy)
                      </span>
                      <div className="flex items-center gap-1.5">
                        {ytDescriptionDraft.trim() !== ytMeta.description.trim() ? (
                          <button
                            type="button"
                            disabled={ytSavingEdit}
                            onClick={() => void handleSaveEditedDescription()}
                            className="inline-flex items-center gap-1 rounded-full bg-primary-container text-on-primary-container px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 cursor-pointer"
                          >
                            {ytSavingEdit ? 'Đang lưu...' : 'Lưu sửa'}
                          </button>
                        ) : copiedKey === 'saved-desc' ? (
                          <span className="text-[11px] text-primary font-semibold">
                            Đã lưu ✓
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            void copyText('desc', fullYoutubeDescription)
                          }
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            copiedKey === 'desc'
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                          }`}
                        >
                          {copiedKey === 'desc' ? (
                            <>
                              <Check className="h-3 w-3" /> Đã copy
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy mô tả
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={5}
                      value={ytDescriptionDraft}
                      onChange={(e) => setYtDescriptionDraft(e.target.value)}
                      className="w-full rounded-xl border border-outline-variant bg-surface-lowest px-3 py-2 text-xs text-on-surface leading-relaxed focus:outline-none focus:border-primary resize-y"
                    />
                  </div>

                  {/* Hashtags & SEO Tags */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-outline-variant bg-surface-container/60 p-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-on-surface">
                          Hashtags ({ytMeta.hashtags.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText('hashtags', ytMeta.hashtags.join(' '))
                          }
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                            copiedKey === 'hashtags'
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                          }`}
                        >
                          {copiedKey === 'hashtags' ? (
                            <>
                              <Check className="h-2.5 w-2.5" /> Đã copy
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {ytMeta.hashtags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-surface-high px-2 py-0.5 font-mono text-[10px] text-primary"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-outline-variant bg-surface-container/60 p-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-on-surface">
                          Từ khóa YouTube ({ytMeta.tags.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText('tags', ytMeta.tags.join(', '))
                          }
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                            copiedKey === 'tags'
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                          }`}
                        >
                          {copiedKey === 'tags' ? (
                            <>
                              <Check className="h-2.5 w-2.5" /> Đã copy
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-on-surface-variant leading-relaxed">
                        {ytMeta.tags.join(', ')}
                      </p>
                    </div>
                  </div>
                </div>
              ) : !ytGenerating ? (
                <div className="rounded-xl border border-dashed border-outline-variant/80 bg-surface-lowest/60 px-4 py-6 text-center space-y-1.5">
                  <Sparkles className="h-5 w-5 text-primary mx-auto" />
                  <p className="font-semibold text-on-surface">
                    Chưa có tiêu đề &amp; mô tả cho video này
                  </p>
                  <p className="text-[11px] text-on-surface-variant max-w-sm mx-auto">
                    Bấm <strong>Tạo tiêu đề &amp; mô tả YouTube</strong> ở trên — AI sẽ đọc kịch bản ({cues.length} dòng) để viết sẵn 4 tiêu đề, mô tả chuẩn SEO và bộ từ khóa, đồng thời lưu vào dự án.
                  </p>
                </div>
              ) : null}
            </div>

            <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-outline-variant/60 bg-muted/40 px-4 sm:px-5 py-2.5 sm:py-3 gap-2 flex-wrap sm:flex-nowrap">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
              >
                Đóng
              </Button>
              {ytMeta ? (
                <Button
                  type="button"
                  onClick={() => {
                    const chosenTitle =
                      ytMeta.titles[selectedTitleIdx] ?? ytMeta.titles[0] ?? '';
                    const bundle = [
                      chosenTitle,
                      '',
                      fullYoutubeDescription,
                    ].join('\n');
                    void copyText('all', bundle);
                  }}
                >
                  {copiedKey === 'all' ? (
                    <>
                      <Check className="size-3.5" />
                      Đã copy trọn bộ
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copy trọn bộ (Tiêu đề + Mô tả)
                    </>
                  )}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : (
          <ThumbnailCreatorTab
            videoFile={videoFile}
            logoFile={logoFile}
            blurBox={blurBox}
            defaultAspectRatio={videoEdit.aspectRatio}
            videoWidth={videoWidth}
            videoHeight={videoHeight}
            suggestedTitle={
              ytMeta?.titles[selectedTitleIdx] ?? ytMeta?.titles[0] ?? ''
            }
            projectTitle={projectTitle}
            onClose={() => handleClose(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
