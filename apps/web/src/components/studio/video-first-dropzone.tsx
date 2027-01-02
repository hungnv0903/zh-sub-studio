'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Film,
  FolderOpen,
  Link2,
  ListChecks,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  UploadCloud,
  User,
  Video,
  Wand2,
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
  MAX_CONCURRENT_SOCIAL_DOWNLOADS,
  makeSocialVideoKey,
  useDownloadQueueStore,
} from '@/lib/download-queue-store';
import {
  ASR_ENGINE_HINTS,
  ASR_ENGINE_LABELS,
  SOURCE_LANGUAGE_LABELS,
  TARGET_LANGUAGE_LABELS,
  TRANSLATION_PRESET_LABELS,
  type AsrEngineMode,
  type SeriesItem,
  type SocialVideoPlatform,
  type SourceLanguage,
  type TargetLanguage,
  type TranslationPresetId,
} from '@/lib/types';

interface VideoFirstDropzoneProps {
  seriesList: SeriesItem[];
  existingProjectIds?: string[];
  processing: boolean;
  progress: number;
  stage: string;
  error: string | null;
  onStartVideoPipeline: (params: {
    videoFile: File;
    title?: string;
    preset: TranslationPresetId;
    sourceLanguage: SourceLanguage;
    targetLanguage: TargetLanguage;
    asrEngine: AsrEngineMode;
    seriesId?: string;
    autoTranslate: boolean;
  }) => Promise<string | void>;
  onOpenExistingProject?: (projectId: string) => void;
  onOpenSrtUpload: () => void;
}

const PRESET_ENTRIES = Object.entries(TRANSLATION_PRESET_LABELS) as Array<
  [TranslationPresetId, string]
>;
const SOURCE_LANG_ENTRIES = Object.entries(SOURCE_LANGUAGE_LABELS) as Array<
  [SourceLanguage, string]
>;
const TARGET_LANG_ENTRIES = Object.entries(TARGET_LANGUAGE_LABELS) as Array<
  [TargetLanguage, string]
>;
const ASR_ENGINE_ENTRIES = Object.entries(ASR_ENGINE_LABELS) as Array<
  [AsrEngineMode, string]
>;

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatSizeMb(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function VideoFirstDropzone({
  seriesList,
  existingProjectIds,
  processing,
  progress,
  stage,
  error,
  onStartVideoPipeline,
  onOpenExistingProject,
  onOpenSrtUpload,
}: VideoFirstDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [preset, setPreset] = useState<TranslationPresetId>('douyin_entertainment');
  const [sourceLanguage, setSourceLanguage] = useState<SourceLanguage>('zh');
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>('vi');
  const [asrEngine, setAsrEngine] = useState<AsrEngineMode>('tinyasr');
  const [seriesId, setSeriesId] = useState('none');
  const [autoTranslate, setAutoTranslate] = useState(true);

  const handleSourceLanguageChange = (nextSource: SourceLanguage) => {
    setSourceLanguage(nextSource);
    if (nextSource === 'vi' && targetLanguage === 'vi') {
      setTargetLanguage('none');
    } else if (nextSource === 'en' && targetLanguage === 'en-US') {
      setTargetLanguage('none');
    } else if (nextSource === 'zh' && targetLanguage === 'none') {
      setTargetLanguage('vi');
    }
  };

  // TikTok / Douyin link downloader states (core UI state persisted in global store across Studio switches)
  const sourceMode = useDownloadQueueStore((s) => s.sourceMode);
  const setSourceMode = useDownloadQueueStore((s) => s.setSourceMode);
  const socialInput = useDownloadQueueStore((s) => s.socialInput);
  const setSocialInput = useDownloadQueueStore((s) => s.setSocialInput);
  const resolvedSocial = useDownloadQueueStore((s) => s.resolvedSocial);
  const setResolvedSocial = useDownloadQueueStore((s) => s.setResolvedSocial);
  const selectedQualityId = useDownloadQueueStore((s) => s.selectedQualityId);
  const setSelectedQualityId = useDownloadQueueStore(
    (s) => s.setSelectedQualityId,
  );
  const [resolvingSocial, setResolvingSocial] = useState(false);
  const [importingStudioTaskId, setImportingStudioTaskId] = useState<
    string | null
  >(null);
  const [socialError, setSocialError] = useState<string | null>(null);
  const [coverBroken, setCoverBroken] = useState(false);
  const studioWaitAbortRef = useRef<AbortController | null>(null);

  // Unified global download engine (max 2 concurrent + merged disk/Studio intents + 1-file RAM cache)
  const downloadTasks = useDownloadQueueStore((s) => s.tasks);
  const projectLinks = useDownloadQueueStore((s) => s.projectLinks);
  const hydrateDownloadHistory = useDownloadQueueStore(
    (s) => s.hydrateFromStorage,
  );
  const requestDownload = useDownloadQueueStore((s) => s.requestDownload);
  const cancelOpenStudio = useDownloadQueueStore((s) => s.cancelOpenStudio);
  const saveCachedTaskToDisk = useDownloadQueueStore(
    (s) => s.saveCachedTaskToDisk,
  );
  const cancelDownloadTask = useDownloadQueueStore((s) => s.cancelTask);
  const retryDownloadTask = useDownloadQueueStore((s) => s.retryTask);
  const redownloadTask = useDownloadQueueStore((s) => s.redownloadTask);
  const removeDownloadTask = useDownloadQueueStore((s) => s.removeTask);
  const clearFinishedDownloads = useDownloadQueueStore((s) => s.clearFinished);
  const getCachedQueueFile = useDownloadQueueStore((s) => s.getCachedFile);
  const linkProjectToVideo = useDownloadQueueStore((s) => s.linkProjectToVideo);

  useEffect(() => {
    hydrateDownloadHistory();
  }, [hydrateDownloadHistory]);

  const existingProjectIdSet = useMemo(
    () => (existingProjectIds ? new Set(existingProjectIds) : null),
    [existingProjectIds],
  );

  const getLinkedProjectId = (
    platform: SocialVideoPlatform,
    videoId: string,
  ): string | null => {
    const linked = projectLinks[makeSocialVideoKey(platform, videoId)];
    if (!linked) return null;
    if (existingProjectIdSet && !existingProjectIdSet.has(linked)) {
      return null;
    }
    return linked;
  };

  const activeQueueCount = downloadTasks.filter(
    (t) => t.status === 'downloading',
  ).length;
  const queuedCount = downloadTasks.filter((t) => t.status === 'queued').length;
  const finishedCount = downloadTasks.filter(
    (t) =>
      t.status === 'completed' ||
      t.status === 'error' ||
      t.status === 'cancelled',
  ).length;

  const studioBusy = processing || importingStudioTaskId !== null;

  const pickVideo = (file: File | null) => {
    if (!file) return;
    setVideoFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    if (dropped && dropped.type.startsWith('video/')) {
      pickVideo(dropped);
    }
  };

  const handleStart = async () => {
    if (!videoFile) return;
    await onStartVideoPipeline({
      videoFile,
      title: title.trim() || undefined,
      preset,
      sourceLanguage,
      targetLanguage,
      asrEngine,
      seriesId: seriesId === 'none' ? undefined : seriesId,
      autoTranslate: targetLanguage !== 'none' && autoTranslate,
    });
  };

  const handleResolveSocial = async () => {
    if (!socialInput.trim() || resolvingSocial) return;
    setResolvingSocial(true);
    setSocialError(null);
    setResolvedSocial(null);
    setCoverBroken(false);
    try {
      const info = await apiClient.resolveSocialVideo(socialInput);
      setResolvedSocial(info);
      setSelectedQualityId(
        info.defaultQualityId || info.qualities?.[0]?.id || '',
      );
      setTitle(info.title.slice(0, 80));
    } catch (err: unknown) {
      setSocialError(
        err instanceof Error
          ? err.message
          : 'Không phân tích được link TikTok / Douyin.',
      );
    } finally {
      setResolvingSocial(false);
    }
  };

  const activeSocialQuality =
    resolvedSocial?.qualities?.find((q) => q.id === selectedQualityId) ??
    resolvedSocial?.qualities?.[0] ??
    null;
  const activeSocialDownloadUrl =
    activeSocialQuality?.downloadUrl || resolvedSocial?.downloadUrl || '';
  const activeQueueTaskForCurrent = activeSocialDownloadUrl
    ? downloadTasks.find(
        (t) =>
          t.downloadUrl === activeSocialDownloadUrl &&
          (t.status === 'downloading' || t.status === 'queued'),
      )
    : undefined;

  const handleCancelStudioWait = (taskId: string) => {
    studioWaitAbortRef.current?.abort();
    cancelOpenStudio(taskId);
  };

  const handleOpenQueueTaskInStudio = async (task: {
    id: string;
    platform: SocialVideoPlatform;
    videoId: string;
    downloadUrl: string;
    title: string;
  }) => {
    const linkedProjectId = getLinkedProjectId(task.platform, task.videoId);
    if (linkedProjectId && onOpenExistingProject) {
      onOpenExistingProject(linkedProjectId);
      return;
    }
    if (studioBusy) return;
    setSocialError(null);
    const cachedFile = getCachedQueueFile(task.downloadUrl);
    try {
      let file = cachedFile;
      if (!file) {
        const promise = redownloadTask(task.id, {
          saveToDisk: false,
          openStudio: true,
        });
        if (!promise) return;
        setImportingStudioTaskId(task.id);
        file = await promise;
      }
      setVideoFile(file);
      const createdId = await onStartVideoPipeline({
        videoFile: file,
        title: title.trim() || task.title.slice(0, 80),
        preset,
        sourceLanguage,
        targetLanguage,
        asrEngine,
        seriesId: seriesId === 'none' ? undefined : seriesId,
        autoTranslate: targetLanguage !== 'none' && autoTranslate,
      });
      if (typeof createdId === 'string' && createdId) {
        linkProjectToVideo(task.platform, task.videoId, createdId);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSocialError(
        err instanceof Error
          ? err.message
          : 'Không thể nạp video vào Studio.',
      );
    } finally {
      setImportingStudioTaskId(null);
    }
  };

  const handleDownloadSocialToDisk = () => {
    if (!resolvedSocial || !activeSocialDownloadUrl) return;
    setSocialError(null);
    requestDownload({
      platform: resolvedSocial.platform,
      videoId: resolvedSocial.videoId,
      title: resolvedSocial.title,
      filename: resolvedSocial.filename,
      coverUrl: resolvedSocial.coverUrl,
      qualityId: activeSocialQuality?.id,
      qualityLabel: activeSocialQuality?.label || 'MP4 HD',
      downloadUrl: activeSocialDownloadUrl,
      sourceUrl: socialInput.trim() || undefined,
      expectedBytes: activeSocialQuality?.sizeBytes,
      saveToDisk: true,
      openStudio: false,
    });
  };

  const linkedProjectIdForResolved = resolvedSocial
    ? getLinkedProjectId(resolvedSocial.platform, resolvedSocial.videoId)
    : null;

  const handleImportSocialToStudio = async () => {
    if (!resolvedSocial || !activeSocialDownloadUrl) return;
    if (linkedProjectIdForResolved && onOpenExistingProject) {
      onOpenExistingProject(linkedProjectIdForResolved);
      return;
    }
    if (studioBusy) return;

    setSocialError(null);
    const { taskId, promise, reusedCache } = requestDownload({
      platform: resolvedSocial.platform,
      videoId: resolvedSocial.videoId,
      title: resolvedSocial.title,
      filename: resolvedSocial.filename,
      coverUrl: resolvedSocial.coverUrl,
      qualityId: activeSocialQuality?.id,
      qualityLabel: activeSocialQuality?.label || 'MP4 HD',
      downloadUrl: activeSocialDownloadUrl,
      sourceUrl: socialInput.trim() || undefined,
      expectedBytes: activeSocialQuality?.sizeBytes,
      saveToDisk: false,
      openStudio: true,
    });

    const waitController = new AbortController();
    studioWaitAbortRef.current = waitController;
    if (!reusedCache) {
      setImportingStudioTaskId(taskId);
    }

    try {
      const abortPromise = new Promise<never>((_, reject) => {
        waitController.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Đã hủy mở Studio.', 'AbortError')),
          { once: true },
        );
      });
      const file = reusedCache
        ? await promise
        : await Promise.race([promise, abortPromise]);

      setVideoFile(file);
      const createdId = await onStartVideoPipeline({
        videoFile: file,
        title: title.trim() || resolvedSocial.title.slice(0, 80),
        preset,
        sourceLanguage,
        targetLanguage,
        asrEngine,
        seriesId: seriesId === 'none' ? undefined : seriesId,
        autoTranslate: targetLanguage !== 'none' && autoTranslate,
      });
      if (typeof createdId === 'string' && createdId) {
        linkProjectToVideo(
          resolvedSocial.platform,
          resolvedSocial.videoId,
          createdId,
        );
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSocialError(
        err instanceof Error
          ? err.message
          : 'Không thể nạp video vào Studio.',
      );
    } finally {
      studioWaitAbortRef.current = null;
      setImportingStudioTaskId(null);
    }
  };

  return (
    <section className="rounded-2xl bg-surface-low p-3.5 sm:p-6 lg:p-7 space-y-4 sm:space-y-5 border border-outline-variant/60">
      {/* 2-Tab Source Switcher: Local MP4 vs TikTok/Douyin Link */}
      <div
        role="tablist"
        aria-label="Nguồn video đầu vào"
        className="grid grid-cols-2 gap-1 p-1 rounded-full bg-surface-container max-w-md mx-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={sourceMode === 'local'}
          disabled={studioBusy}
          onClick={() => setSourceMode('local')}
          className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-full py-1.5 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
            sourceMode === 'local'
              ? 'bg-primary text-primary-foreground'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <Film className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Video trên máy (.MP4)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sourceMode === 'social'}
          disabled={studioBusy}
          onClick={() => setSourceMode('social')}
          className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-full py-1.5 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
            sourceMode === 'social'
              ? 'bg-primary text-primary-foreground'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <Link2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Tải TikTok / Douyin</span>
          {activeQueueCount + queuedCount > 0 ? (
            <span
              className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] tabular-nums shrink-0 ${
                sourceMode === 'social'
                  ? 'bg-primary-foreground/20 text-primary-foreground'
                  : 'bg-primary/20 text-primary'
              }`}
            >
              {activeQueueCount + queuedCount}
            </span>
          ) : null}
        </button>
      </div>

      {sourceMode === 'local' ? (
        /* Drag & Drop Local Video Zone */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => {
            if (!studioBusy) inputRef.current?.click();
          }}
          className={`group flex cursor-pointer flex-col items-center justify-center gap-3 sm:gap-4 rounded-2xl border border-dashed px-4 py-6 sm:px-6 sm:py-10 text-center transition-colors ${
            dragging
              ? 'border-primary bg-primary/5'
              : videoFile
                ? 'border-primary/60 bg-surface-lowest'
                : 'border-outline-variant bg-surface-lowest hover:border-primary/70'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="hidden"
            disabled={studioBusy}
            onChange={(e) => pickVideo(e.target.files?.[0] ?? null)}
          />

          <div className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-primary-container text-primary transition-transform group-hover:scale-105">
            <Film className="h-6 w-6 sm:h-7 sm:w-7" />
          </div>

          <div className="space-y-1.5 max-w-xl">
            <h2 className="font-heading text-base sm:text-xl font-bold text-on-surface text-balance break-words">
              {videoFile
                ? videoFile.name
                : 'Chạm hoặc kéo thả video .MP4 để tách & dịch sub'}
            </h2>
            <p className="text-xs text-on-surface-variant text-pretty">
              {videoFile
                ? asrEngine === 'tinyasr'
                  ? `Dung lượng gốc: ${(videoFile.size / 1024 / 1024).toFixed(1)} MB — tách sub 100% cục bộ bằng TinyASR ngay trên trình duyệt, không gửi video hay audio lên máy chủ.`
                  : `Dung lượng gốc: ${(videoFile.size / 1024 / 1024).toFixed(1)} MB — giữ nguyên trên máy, chỉ tải audio 16kHz nén nhẹ lên máy chủ.`
                : asrEngine === 'tinyasr'
                  ? 'Video & giọng nói xử lý 100% cục bộ trên trình duyệt (TinyASR) — miễn phí, không giới hạn quota.'
                  : 'Video giữ 100% cục bộ trên trình duyệt — không tải video gốc lên máy chủ.'}
            </p>
          </div>

          {/* 3-Step Visual Pipeline Pills */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-2.5 py-1 sm:px-3 sm:py-1.5 font-mono text-[10px] sm:text-[11px] font-medium text-on-surface">
              <Cpu className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-primary" />
              {asrEngine === 'tinyasr' ? '1. Giải mã PCM 16kHz' : '1. ffmpeg.wasm 16kHz'}
            </span>
            <ArrowRight className="hidden sm:inline h-3.5 w-3.5 text-on-surface-variant" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-2.5 py-1 sm:px-3 sm:py-1.5 font-mono text-[10px] sm:text-[11px] font-medium text-on-surface">
              <AudioLines className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-sky-accent" />
              {asrEngine === 'tinyasr'
                ? '2. TinyASR WASM (0 Quota)'
                : asrEngine === 'gemini'
                  ? '2. Gemini Audio ASR'
                  : asrEngine === 'fast'
                    ? '2. Whisper Turbo + Bù Gemini'
                    : '2. Whisper v3 + Bù Gemini'}
            </span>
            <ArrowRight className="hidden sm:inline h-3.5 w-3.5 text-on-surface-variant" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-2.5 py-1 sm:px-3 sm:py-1.5 font-mono text-[10px] sm:text-[11px] font-medium text-on-surface">
              <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-coral" />
              {targetLanguage === 'none'
                ? '3. Tạo sub gốc tức thì'
                : '3. Gemini Ngữ cảnh'}
            </span>
          </div>
        </div>
      ) : (
        /* TikTok & Douyin No-Watermark Link Downloader */
        <div className="rounded-2xl border border-outline-variant/70 bg-surface-lowest p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
          <div className="space-y-1">
            <h2 className="font-heading text-base sm:text-lg font-bold text-on-surface flex items-center gap-2">
              <Link2 className="h-4 w-4 sm:h-4.5 sm:w-4.5 text-primary shrink-0" />
              Tải video TikTok / Douyin không logo (No-Watermark)
            </h2>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              Dán link trực tiếp hoặc dán nguyên đoạn chia sẻ từ app Douyin / TikTok — hệ thống tự bóc link MP4 HD, cho phép tải về máy hoặc đưa thẳng vào Studio dịch phụ đề.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={socialInput}
                disabled={resolvingSocial}
                onChange={(e) => setSocialInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleResolveSocial();
                  }
                }}
                placeholder="VD: https://v.douyin.com/xxxx/ hoặc link TikTok..."
                className="w-full rounded-xl bg-surface-container pl-3.5 pr-8 py-2.5 text-xs sm:text-sm text-on-surface placeholder:text-on-surface-variant/55 border border-outline-variant/60 focus:outline-none focus:border-primary"
              />
              {socialInput && !resolvingSocial ? (
                <button
                  type="button"
                  aria-label="Xóa đường link"
                  onClick={() => {
                    setSocialInput('');
                    setResolvedSocial(null);
                    setSocialError(null);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              disabled={!socialInput.trim() || resolvingSocial}
              onClick={() => void handleResolveSocial()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity cursor-pointer shrink-0"
            >
              {resolvingSocial ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang lấy link...
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  Lấy video
                </>
              )}
            </button>
          </div>

          {socialError ? (
            <p className="rounded-xl border border-coral/40 bg-coral-container/40 px-3.5 py-2 text-xs text-on-coral-container">
              {socialError}
            </p>
          ) : null}

          {resolvedSocial ? (
            <div className="rounded-xl border border-primary/45 bg-surface-container/70 p-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row gap-3.5 items-start">
              <div className="h-24 w-20 shrink-0 rounded-lg bg-surface-lowest border border-outline-variant/50 overflow-hidden flex items-center justify-center">
                {resolvedSocial.coverUrl && !coverBroken ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={resolvedSocial.coverUrl}
                    alt={resolvedSocial.title}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverBroken(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Video className="h-6 w-6 text-on-surface-variant/60" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      resolvedSocial.platform === 'douyin'
                        ? 'bg-coral-container text-on-coral-container'
                        : 'bg-sky-accent/20 text-sky-accent'
                    }`}
                  >
                    {resolvedSocial.platform === 'douyin' ? 'Douyin' : 'TikTok'}
                  </span>
                  <span className="rounded-full bg-primary/15 text-primary px-2 py-0.5 text-[10px] font-semibold">
                    Không logo (MP4)
                  </span>
                  {resolvedSocial.durationSec > 0 ? (
                    <span className="font-mono text-[10px] text-on-surface-variant">
                      {formatDuration(resolvedSocial.durationSec)}
                    </span>
                  ) : null}
                </div>

                <p className="text-xs sm:text-sm font-semibold text-on-surface line-clamp-2 leading-snug">
                  {resolvedSocial.title}
                </p>

                <p className="inline-flex items-center gap-1 text-[11px] text-on-surface-variant">
                  <User className="h-3 w-3 shrink-0" />
                  <span className="truncate">{resolvedSocial.author}</span>
                </p>

                {resolvedSocial.qualities && resolvedSocial.qualities.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      Chất lượng:
                    </span>
                    {resolvedSocial.qualities.map((q) => {
                      const active =
                        (activeSocialQuality?.id ?? '') === q.id;
                      const sizeLabel = formatSizeMb(q.sizeBytes);
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setSelectedQualityId(q.id)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'border-primary bg-primary/15 text-primary'
                              : 'border-outline-variant/60 bg-surface-lowest text-on-surface-variant hover:text-on-surface hover:border-outline-variant'
                          }`}
                        >
                          <span>{q.label}</span>
                          {sizeLabel ? (
                            <span className="font-mono text-[10px] opacity-80">
                              · {sizeLabel}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {activeSocialQuality?.sizeBytes &&
                activeSocialQuality.sizeBytes > 200 * 1024 * 1024 ? (
                  <p className="text-[10px] text-on-surface-variant/85">
                    Bản gốc dung lượng lớn ({formatSizeMb(activeSocialQuality.sizeBytes)}): vui lòng giữ tab mở tới khi đạt 100%, hoặc chọn <strong className="text-on-surface">1080p Full HD</strong> để tải nhanh hơn.
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(activeQueueTaskForCurrent?.saveToDisk)}
                    onClick={handleDownloadSocialToDisk}
                    className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {activeQueueTaskForCurrent?.saveToDisk &&
                    activeQueueTaskForCurrent.status === 'downloading' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                        Đang lưu máy ({activeQueueTaskForCurrent.progress}%)
                      </>
                    ) : activeQueueTaskForCurrent?.saveToDisk &&
                      activeQueueTaskForCurrent.status === 'queued' ? (
                      <>
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        Đã xếp hàng lưu máy
                      </>
                    ) : activeQueueTaskForCurrent ? (
                      <>
                        <Download className="h-3.5 w-3.5 text-primary" />
                        Lưu thêm về máy
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5 text-primary" />
                        Tải MP4 về máy
                      </>
                    )}
                  </button>
                  {linkedProjectIdForResolved && onOpenExistingProject ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenExistingProject(linkedProjectIdForResolved)
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Mở lại Studio (đã tạo)
                    </button>
                  ) : activeQueueTaskForCurrent?.openStudio ? (
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-surface-lowest px-3 py-1.5 border border-primary/45 text-xs text-primary font-medium">
                      <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                      <span>Tải xong sẽ tự mở Studio</span>
                      <button
                        type="button"
                        aria-label="Hủy tự mở Studio"
                        title={
                          activeQueueTaskForCurrent.saveToDisk
                            ? 'Hủy tự mở Studio (vẫn giữ tải lưu máy)'
                            : 'Hủy tải & mở Studio'
                        }
                        onClick={() =>
                          handleCancelStudioWait(activeQueueTaskForCurrent.id)
                        }
                        className="h-4 w-4 rounded-full text-on-surface-variant hover:text-coral hover:bg-surface-high inline-flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={studioBusy}
                      onClick={() => void handleImportSocialToStudio()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-45 transition-opacity cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Đưa vào Studio (Tạo sub AI)
                    </button>
                  )}
                </div>
              </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-on-surface-variant/80">
              <span>Hỗ trợ:</span>
              <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono">
                tiktok.com
              </span>
              <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono">
                vt.tiktok.com
              </span>
              <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono">
                douyin.com
              </span>
              <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono">
                v.douyin.com
              </span>
            </div>
          )}
        </div>
      )}

      {/* Parallel Social Download Queue (max 2 concurrent + FIFO waiting list) */}
      {downloadTasks.length > 0 ? (
        <div className="rounded-xl border border-outline-variant/70 bg-surface-lowest p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-primary shrink-0" />
              <span className="text-xs font-semibold text-on-surface">
                Danh sách tải ({downloadTasks.length})
              </span>
              {activeQueueCount > 0 ? (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary tabular-nums">
                  Đang tải {activeQueueCount}/{MAX_CONCURRENT_SOCIAL_DOWNLOADS}
                </span>
              ) : null}
              {queuedCount > 0 ? (
                <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono text-[10px] text-on-surface-variant tabular-nums">
                  Chờ {queuedCount}
                </span>
              ) : null}
            </div>
            {finishedCount > 0 ? (
              <button
                type="button"
                onClick={clearFinishedDownloads}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                Xóa đã xong
              </button>
            ) : null}
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {downloadTasks.map((task) => {
              const loadedMb = (task.loadedBytes / (1024 * 1024)).toFixed(1);
              const totalMb =
                task.totalBytes > 0
                  ? `${(task.totalBytes / (1024 * 1024)).toFixed(1)} MB`
                  : '';
              const speedStr =
                task.speedBytesPerSec > 0
                  ? `${(task.speedBytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
                  : '';
              const etaStr =
                task.totalBytes > task.loadedBytes &&
                task.speedBytesPerSec > 50_000
                  ? `còn ~${Math.max(
                      1,
                      Math.round(
                        (task.totalBytes - task.loadedBytes) /
                          task.speedBytesPerSec,
                      ),
                    )}s`
                  : '';

              return (
                <div
                  key={task.id}
                  className={`rounded-lg border px-3 py-2 flex items-center gap-3 ${
                    task.status === 'downloading'
                      ? 'border-primary/40 bg-surface-container/75'
                      : task.status === 'error'
                        ? 'border-coral/40 bg-coral-container/15'
                        : 'border-outline-variant/50 bg-surface-container/40'
                  }`}
                >
                  <div className="h-10 w-9 shrink-0 rounded-md bg-surface-lowest border border-outline-variant/40 overflow-hidden flex items-center justify-center">
                    {task.coverUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={task.coverUrl}
                        alt={task.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Video className="h-4 w-4 text-on-surface-variant/60" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[9px] font-semibold uppercase shrink-0 ${
                          task.platform === 'douyin'
                            ? 'bg-coral-container text-on-coral-container'
                            : 'bg-sky-accent/20 text-sky-accent'
                        }`}
                      >
                        {task.platform === 'douyin' ? 'Douyin' : 'TikTok'}
                      </span>
                      <span className="rounded-full bg-surface-lowest border border-outline-variant/50 px-1.5 py-0.2 text-[9px] font-medium text-on-surface-variant shrink-0">
                        {task.qualityLabel}
                      </span>
                      {(task.status === 'downloading' ||
                        task.status === 'queued') &&
                      task.openStudio ? (
                        <span className="rounded-full bg-primary/15 px-1.5 py-0.2 text-[9px] font-semibold text-primary shrink-0">
                          {task.saveToDisk
                            ? 'Lưu máy + Mở Studio'
                            : '→ Mở Studio'}
                        </span>
                      ) : null}
                      <span
                        className="text-xs font-medium text-on-surface truncate"
                        title={task.filename}
                      >
                        {task.filename}
                      </span>
                    </div>

                    {task.status === 'downloading' ? (
                      <div className="flex items-center gap-2">
                        <Progress
                          value={task.progress}
                          className="h-1.5 flex-1 min-w-20"
                        />
                        <span className="font-mono text-[10px] text-primary tabular-nums shrink-0">
                          {task.progress}%
                        </span>
                        <span className="hidden sm:inline font-mono text-[10px] text-on-surface-variant tabular-nums shrink-0">
                          {loadedMb}
                          {totalMb ? ` / ${totalMb}` : ' MB'}
                          {speedStr ? ` · ${speedStr}` : ''}
                          {etaStr ? ` · ${etaStr}` : ''}
                        </span>
                      </div>
                    ) : task.status === 'queued' ? (
                      <p className="inline-flex items-center gap-1 text-[11px] text-on-surface-variant">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>
                          Đang chờ lượt{totalMb ? ` · ${totalMb}` : ''}...
                        </span>
                      </p>
                    ) : task.status === 'completed' ? (
                      <p className="inline-flex items-center gap-1 text-[11px] text-primary font-medium">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span>
                          {task.savedToDisk
                            ? 'Đã lưu về máy'
                            : 'Đã tải xong (Sẵn sàng)'}
                          {totalMb ? ` · ${totalMb}` : ''}
                        </span>
                      </p>
                    ) : task.status === 'cancelled' ? (
                      <p className="text-[11px] text-on-surface-variant truncate">
                        {task.error || 'Đã hủy tải'}
                      </p>
                    ) : (
                      <p className="inline-flex items-center gap-1 text-[11px] text-coral truncate">
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {task.error || 'Tải thất bại'}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {task.status === 'completed' &&
                    task.hasCachedFile &&
                    !task.savedToDisk ? (
                      <button
                        type="button"
                        title="Lưu file MP4 vừa tải xuống máy (0s, không tải lại)"
                        onClick={() => saveCachedTaskToDisk(task.id)}
                        className="h-7 px-2 rounded-full bg-surface-high text-[11px] font-medium text-on-surface hover:bg-surface-highest inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="h-3 w-3 text-primary" />
                        <span className="hidden sm:inline">Lưu MP4</span>
                      </button>
                    ) : task.status === 'completed' && !task.hasCachedFile ? (
                      <button
                        type="button"
                        title="Tải lại file MP4 về máy (tự làm mới link nếu đã hết hạn)"
                        aria-label="Tải lại MP4"
                        onClick={() => {
                          void redownloadTask(task.id, {
                            saveToDisk: true,
                            openStudio: false,
                          });
                        }}
                        className="h-7 px-2 rounded-full bg-surface-high text-[11px] font-medium text-on-surface hover:bg-surface-highest inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="h-3 w-3 text-primary" />
                        <span className="hidden sm:inline">Tải lại</span>
                      </button>
                    ) : null}

                    {(() => {
                      const linkedProjectId = getLinkedProjectId(
                        task.platform,
                        task.videoId,
                      );
                      if (linkedProjectId && onOpenExistingProject) {
                        return (
                          <button
                            type="button"
                            title="Mở lại dự án Studio đã tạo (không tạo bản trùng)"
                            onClick={() =>
                              onOpenExistingProject(linkedProjectId)
                            }
                            className="h-7 px-2.5 rounded-full bg-surface-high border border-primary/45 text-[11px] font-semibold text-primary hover:bg-primary/15 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FolderOpen className="h-3 w-3" />
                            <span>Mở lại Studio</span>
                          </button>
                        );
                      }
                      if (task.status === 'completed') {
                        return (
                          <button
                            type="button"
                            disabled={studioBusy}
                            title={
                              task.hasCachedFile
                                ? 'Đưa ngay video vừa tải vào Studio (0s, không tải lại)'
                                : 'Tải lại nhanh và đưa video vào Studio tạo sub AI'
                            }
                            onClick={() =>
                              void handleOpenQueueTaskInStudio(task)
                            }
                            className="h-7 px-2.5 rounded-full bg-primary/15 border border-primary/40 text-[11px] font-semibold text-primary hover:bg-primary/25 disabled:opacity-45 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>Vào Studio</span>
                          </button>
                        );
                      }
                      return null;
                    })()}

                    {task.status === 'error' || task.status === 'cancelled' ? (
                      <button
                        type="button"
                        title="Tải lại"
                        aria-label="Tải lại"
                        onClick={() => retryDownloadTask(task.id)}
                        className="h-7 px-2 rounded-full bg-surface-high text-[11px] font-medium text-on-surface hover:bg-surface-highest inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3 text-primary" />
                        <span className="hidden sm:inline">Thử lại</span>
                      </button>
                    ) : null}

                    {task.status === 'downloading' || task.status === 'queued' ? (
                      <button
                        type="button"
                        title="Hủy tải"
                        aria-label="Hủy tải"
                        onClick={() => cancelDownloadTask(task.id)}
                        className="h-7 w-7 rounded-full text-on-surface-variant hover:text-coral hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        title="Xóa khỏi danh sách"
                        aria-label="Xóa khỏi danh sách"
                        onClick={() => removeDownloadTask(task.id)}
                        className="h-7 w-7 rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-high inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Language Pair & ASR Engine Selection */}
      <div className="rounded-xl bg-surface-container p-3 sm:p-4 space-y-2.5">
        <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-on-surface-variant">
              Ngôn ngữ nói trong video
            </span>
            <Select
              value={sourceLanguage}
              onValueChange={(value) => {
                if (value) handleSourceLanguageChange(value as SourceLanguage);
              }}
            >
              <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
                <SelectValue>{SOURCE_LANGUAGE_LABELS[sourceLanguage]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SOURCE_LANG_ENTRIES.map(([id, label]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-on-surface-variant">
              Phụ đề đầu ra
            </span>
            <Select
              value={targetLanguage}
              onValueChange={(value) => {
                if (value) setTargetLanguage(value as TargetLanguage);
              }}
            >
              <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
                <SelectValue>{TARGET_LANGUAGE_LABELS[targetLanguage]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {TARGET_LANG_ENTRIES.map(([id, label]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-on-surface-variant">
              Bộ nhận diện giọng nói (ASR)
            </span>
            <Select
              value={asrEngine}
              onValueChange={(value) => {
                if (value) setAsrEngine(value as AsrEngineMode);
              }}
            >
              <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
                <SelectValue>{ASR_ENGINE_LABELS[asrEngine]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ASR_ENGINE_ENTRIES.map(([id, label]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="text-[11px] text-on-surface-variant/85 leading-relaxed">
          {ASR_ENGINE_HINTS[asrEngine]}
        </p>
      </div>

      {/* 3-Column Configuration Form */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 rounded-xl bg-surface-container p-3 sm:p-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            Tên dự án
          </span>
          <input
            type="text"
            placeholder="Tên tập / video..."
            value={title}
            disabled={studioBusy}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg bg-surface-high px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/60 border-0 focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            Preset văn phong
          </span>
          <Select
            value={preset}
            onValueChange={(value) => {
              if (value) setPreset(value as TranslationPresetId);
            }}
          >
            <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
              <SelectValue>{TRANSLATION_PRESET_LABELS[preset]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {PRESET_ENTRIES.map(([id, label]) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            Bộ phim (tùy chọn)
          </span>
          <Select
            value={seriesId}
            onValueChange={(value) => setSeriesId(value ?? 'none')}
          >
            <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
              <SelectValue>
                {seriesId === 'none'
                  ? 'Không gắn bộ phim'
                  : (seriesList.find((s) => s._id === seriesId)?.title ??
                    'Không gắn bộ phim')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Không gắn bộ phim</SelectItem>
              {seriesList.map((series) => (
                <SelectItem key={series._id} value={series._id}>
                  {series.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Auto-Translate Option (or Auto-Caption info when targetLanguage === 'none') */}
      {targetLanguage === 'none' ? (
        <div className="flex items-center gap-3 rounded-xl bg-surface-container px-4 py-3 text-xs sm:text-sm text-on-surface-variant">
          <Sparkles className="h-4 w-4 text-primary shrink-0" />
          <span className="leading-snug">
            Chế độ <strong className="text-on-surface">Tạo phụ đề gốc (Auto-Caption)</strong>: tự tách lời từ tiếng trong video, thêm dấu câu &amp; ngắt câu thông minh bằng AI, mở thẳng Studio không cần dịch.
          </span>
        </div>
      ) : (
        <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-surface-container px-4 py-3 text-sm text-on-surface">
          <input
            type="checkbox"
            checked={autoTranslate}
            disabled={studioBusy}
            onChange={(e) => setAutoTranslate(e.target.checked)}
            className="h-4.5 w-4.5 rounded bg-surface-highest border-outline-variant accent-primary shrink-0"
          />
          <span className="text-xs sm:text-sm leading-snug">
            Tự động dịch ngay sang{' '}
            <strong>
              {targetLanguage === 'en-US' ? 'Tiếng Anh-Mỹ (en-US)' : 'Tiếng Việt'}
            </strong>{' '}
            sau khi ASR tách lời &amp; ngắt câu thông minh xong (bỏ chọn nếu muốn duyệt Từ điển trước)
          </span>
        </label>
      )}

      {stage ? (
        <div className="flex items-center gap-3 rounded-lg bg-surface-container px-3 py-2 border border-outline-variant/60">
          <Wand2 className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="text-xs font-medium text-on-surface truncate flex-1">
            {stage}
          </span>
          <Progress value={progress} className="w-28 sm:w-40 shrink-0" />
          <span className="font-mono text-xs text-primary tabular-nums shrink-0">
            {progress}%
          </span>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-xl border border-coral/40 bg-coral-container/40 px-3.5 py-2.5 text-xs text-on-coral-container">
          {error}
        </p>
      ) : null}

      {/* Action Row */}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          disabled={studioBusy}
          onClick={onOpenSrtUpload}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-high px-5 py-2.5 text-xs font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-50 transition-colors cursor-pointer"
        >
          <UploadCloud className="h-4 w-4" />
          Hoặc tải file .srt / .ass có sẵn
        </button>

        {sourceMode === 'local' ? (
          <button
            type="button"
            disabled={studioBusy || !videoFile}
            onClick={() => void handleStart()}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            {processing ? 'Đang xử lý...' : 'Tách Sub & Mở Studio'}
          </button>
        ) : null}
      </div>
    </section>
  );
}
