'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  Film,
  Loader2,
  LogOut,
  Mic,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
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
import { Progress } from '@/components/ui/progress';
import { useDubbingManagerStore } from '@/lib/dubbing-manager';
import { useExportManagerStore } from '@/lib/export-manager';
import {
  listCachedProjectFlags,
  loadExportCacheForProject,
  loadLocalVideoForProject,
  type CachedProjectFlags,
  type StoredExportCache,
} from '@/lib/local-media-store';
import {
  formatProjectLanguageBadge,
  type ProjectStatus,
  type ProjectSummary,
  type SeriesItem,
} from '@/lib/types';

type HomeStatusFilter = 'all' | 'completed' | 'draft';

interface ProjectLibraryPanelProps {
  projects: ProjectSummary[];
  seriesList: SeriesItem[];
  selectedId: string | null;
  showVideoHome: boolean;
  loadingList: boolean;
  userEmail: string;
  statusMeta: Record<ProjectStatus, { label: string; className: string }>;
  onRefresh: () => void;
  onSelectProject: (projectId: string) => void;
  onOpenExportModal?: (projectId: string) => void;
  onRenameProject: (projectId: string, newTitle: string) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onSignOut: () => void;
  className?: string;
  onCloseDrawer?: () => void;
}

const thumbMemoryCache = new Map<string, string>();

async function captureVideoThumb(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const done = (dataUrl: string | null) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(dataUrl);
    };

    const timer = window.setTimeout(() => done(null), 4000);

    video.onloadedmetadata = () => {
      const target =
        Number.isFinite(video.duration) && video.duration > 0.6
          ? Math.min(0.8, video.duration * 0.2)
          : 0;
      video.currentTime = target;
    };

    video.onseeked = () => {
      window.clearTimeout(timer);
      try {
        if (video.videoWidth === 0 || video.videoHeight === 0) {
          done(null);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = 112;
        canvas.height = 80;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          done(null);
          return;
        }
        const scale = Math.max(
          canvas.width / video.videoWidth,
          canvas.height / video.videoHeight,
        );
        const w = video.videoWidth * scale;
        const h = video.videoHeight * scale;
        ctx.drawImage(
          video,
          (canvas.width - w) / 2,
          (canvas.height - h) / 2,
          w,
          h,
        );
        done(canvas.toDataURL('image/jpeg', 0.65));
      } catch {
        done(null);
      }
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      done(null);
    };

    video.src = url;
  });
}

function ProjectThumb({
  projectId,
  hasLocalVideo,
}: {
  projectId: string;
  hasLocalVideo: boolean;
}) {
  const [src, setSrc] = useState<string | null>(
    () => thumbMemoryCache.get(projectId) ?? null,
  );

  useEffect(() => {
    if (!hasLocalVideo || thumbMemoryCache.has(projectId)) return;
    let cancelled = false;
    void loadLocalVideoForProject(projectId).then(async (file) => {
      if (cancelled || !file) return;
      const captured = await captureVideoThumb(file);
      if (cancelled || !captured) return;
      thumbMemoryCache.set(projectId, captured);
      setSrc(captured);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, hasLocalVideo]);

  return (
    <div className="h-11 w-14 shrink-0 rounded-lg bg-surface-lowest border border-outline-variant/50 overflow-hidden flex items-center justify-center">
      {src ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover"
        />
      ) : (
        <Video className="h-4 w-4 text-on-surface-variant/60" />
      )}
    </div>
  );
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

export function ProjectLibraryPanel({
  projects,
  seriesList,
  selectedId,
  showVideoHome,
  loadingList,
  userEmail,
  statusMeta,
  onRefresh,
  onSelectProject,
  onOpenExportModal,
  onRenameProject,
  onDeleteProject,
  onSignOut,
  className,
  onCloseDrawer,
}: ProjectLibraryPanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<HomeStatusFilter>('all');
  const [seriesFilter, setSeriesFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [previewExport, setPreviewExport] = useState<{
    projectId: string;
    projectTitle: string;
    record: StoredExportCache;
  } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cachedFlags, setCachedFlags] = useState<CachedProjectFlags>({
    videoIds: new Set(),
    dubbingIds: new Set(),
    exportIds: new Set(),
  });

  const activeExportJob = useExportManagerStore((s) => s.activeJob);
  const cancelExport = useExportManagerStore((s) => s.cancelExport);
  const completedSeqByProject = useExportManagerStore(
    (s) => s.completedSeqByProject,
  );
  const dubbingJobsByProject = useDubbingManagerStore((s) => s.jobsByProject);
  const cancelDubbingJob = useDubbingManagerStore((s) => s.cancelDubbingJob);
  const dubbingCompletedSeqByProject = useDubbingManagerStore(
    (s) => s.completedSeqByProject,
  );
  const completedExportVersion = useMemo(
    () =>
      Object.values(completedSeqByProject).reduce((sum, n) => sum + n, 0) +
      Object.values(dubbingCompletedSeqByProject).reduce((sum, n) => sum + n, 0),
    [completedSeqByProject, dubbingCompletedSeqByProject],
  );

  useEffect(() => {
    let cancelled = false;
    void listCachedProjectFlags().then((flags) => {
      if (!cancelled) setCachedFlags(flags);
    });
    return () => {
      cancelled = true;
    };
  }, [projects.length, completedExportVersion]);

  useEffect(() => {
    const blob = previewExport?.record.blob;
    if (!blob) {
      const timer = window.setTimeout(() => setPreviewUrl(null), 0);
      return () => window.clearTimeout(timer);
    }
    const nextUrl = URL.createObjectURL(blob);
    const timer = window.setTimeout(() => setPreviewUrl(nextUrl), 0);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(nextUrl);
    };
  }, [previewExport?.record.blob]);

  const handlePreviewExportedMp4 = async (
    projectId: string,
    projectTitle: string,
  ) => {
    if (previewLoadingId === projectId) return;
    setPreviewLoadingId(projectId);
    try {
      const stored = await loadExportCacheForProject(projectId);
      if (!stored?.blob) return;
      setPreviewExport({ projectId, projectTitle, record: stored });
    } finally {
      setPreviewLoadingId((prev) => (prev === projectId ? null : prev));
    }
  };

  const handleDownloadExportedMp4 = async (
    projectId: string,
    fallbackTitle: string,
  ) => {
    if (downloadingId === projectId) return;
    setDownloadingId(projectId);
    try {
      const stored = await loadExportCacheForProject(projectId);
      if (!stored?.blob) return;
      const url = URL.createObjectURL(stored.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        stored.filename ||
        `${fallbackTitle.replace(/[^\w\-. ]+/g, '_').trim() || 'video'}-subbed.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_500);
    } finally {
      setDownloadingId((prev) => (prev === projectId ? null : prev));
    }
  };

  const seriesTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of seriesList) {
      map.set(s._id, s.title);
    }
    return map;
  }, [seriesList]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter === 'completed' && p.status !== 'completed') return false;
      if (statusFilter === 'draft' && p.status === 'completed') return false;
      if (seriesFilter !== 'all' && (p.seriesId ?? '') !== seriesFilter) {
        return false;
      }
      if (q && !p.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, search, statusFilter, seriesFilter]);

  const commitRename = async () => {
    if (!editingId) return;
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setSavingRename(true);
    try {
      await onRenameProject(editingId, trimmed);
      setEditingId(null);
    } finally {
      setSavingRename(false);
    }
  };

  return (
    <aside
      className={
        className ??
        'lg:col-span-4 rounded-2xl bg-surface-low border border-outline-variant/60 p-3.5 flex flex-col gap-3 lg:min-h-[600px] lg:max-h-[calc(100vh-5.5rem)]'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
          THƯ VIỆN DỰ ÁN ({filteredProjects.length}/{projects.length})
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Làm mới danh sách dự án"
            onClick={onRefresh}
            className="h-7 w-7 rounded-full bg-surface-container text-on-surface-variant hover:text-on-surface inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          {onCloseDrawer ? (
            <button
              type="button"
              aria-label="Đóng danh sách dự án"
              onClick={onCloseDrawer}
              className="h-7 w-7 rounded-full bg-surface-high text-on-surface hover:bg-surface-highest inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Search & Filter controls */}
      {projects.length > 0 ? (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none h-3.5 w-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm tên dự án..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-full bg-surface-container pl-8 pr-7 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant/60 border border-outline-variant/40 focus:outline-none focus:border-primary"
            />
            {search ? (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'Tất cả'],
                ['completed', 'Đã dịch'],
                ['draft', 'Chưa xong'],
              ] as Array<[HomeStatusFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                  statusFilter === key
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            ))}

            {seriesList.length > 0 ? (
              <select
                aria-label="Lọc theo bộ phim"
                value={seriesFilter}
                onChange={(e) => setSeriesFilter(e.target.value)}
                className="ml-auto rounded-full bg-surface-container px-2.5 py-0.5 text-[10px] font-semibold text-on-surface border border-outline-variant/50 focus:outline-none focus:border-primary max-w-[140px] truncate"
              >
                <option value="all">Mọi bộ phim</option>
                {seriesList.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.title}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Project List */}
      {loadingList ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Đang tải...
        </div>
      ) : projects.length === 0 ? (
        <div className="p-5 rounded-xl bg-surface-container border border-dashed border-outline-variant flex flex-col items-center text-center gap-2.5">
          <div className="h-10 w-10 rounded-full bg-surface-high flex items-center justify-center text-on-surface-variant">
            <Video className="h-5 w-5" />
          </div>
          <p className="text-xs text-on-surface-variant leading-relaxed">
            Chưa có dự án nào. Kéo thả video hoặc bấm &quot;Tải sub&quot; để bắt đầu.
          </p>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="p-5 rounded-xl bg-surface-container/60 text-center text-xs text-on-surface-variant">
          Không tìm thấy dự án phù hợp bộ lọc.
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto timeline-scrollbar space-y-1.5 pr-1">
          {filteredProjects.map((project) => {
            const isSelected = project._id === selectedId && !showVideoHome;
            const meta = statusMeta[project.status];
            const isEditing = editingId === project._id;
            const hasLocalVideo = cachedFlags.videoIds.has(project._id);
            const dubbingJob = dubbingJobsByProject[project._id];
            const isDubbingThis = dubbingJob?.status === 'running';
            const hasDubbing =
              cachedFlags.dubbingIds.has(project._id) ||
              Boolean(dubbingCompletedSeqByProject[project._id]) ||
              Boolean(project.studioConfig?.dubbing?.enabled);
            const hasExport =
              cachedFlags.exportIds.has(project._id) ||
              Boolean(completedSeqByProject[project._id]);
            const isExportingThis = Boolean(
              activeExportJob &&
                (activeExportJob.projectId === project._id ||
                  activeExportJob.cacheProjectKey === project._id),
            );
            const hasYoutubeSeo = Boolean(
              project.youtubeMetadata?.titles &&
                project.youtubeMetadata.titles.length > 0,
            );
            const seriesName = project.seriesId
              ? seriesTitleById.get(project.seriesId)
              : undefined;

            return (
              <div
                key={project._id}
                className={`group rounded-xl px-2.5 py-2 transition-colors border space-y-1.5 ${
                  isExportingThis
                    ? 'bg-primary-container/15 border-primary/50'
                    : isDubbingThis
                      ? 'bg-coral-container/15 border-coral/45'
                      : isSelected
                        ? 'bg-surface-high border-primary/50'
                        : 'bg-surface-container border-transparent hover:bg-surface-high'
                }`}
              >
                {/* Top row: Thumbnail + Title + Status Badges (full card width) */}
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onSelectProject(project._id)}
                    className="shrink-0 cursor-pointer"
                    title={`Mở ${project.title}`}
                  >
                    <ProjectThumb
                      projectId={project._id}
                      hasLocalVideo={hasLocalVideo}
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={editingTitle}
                          disabled={savingRename}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitRename();
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          className="flex-1 min-w-0 rounded-md bg-surface-lowest px-2 py-0.5 text-xs font-semibold text-on-surface border border-primary focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label="Lưu tên mới"
                          disabled={savingRename}
                          onClick={() => void commitRename()}
                          className="h-6 w-6 rounded-full bg-primary text-primary-foreground inline-flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="Hủy đổi tên"
                          disabled={savingRename}
                          onClick={() => setEditingId(null)}
                          className="h-6 w-6 rounded-full bg-surface-highest text-on-surface-variant inline-flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectProject(project._id)}
                        className="w-full text-left cursor-pointer"
                      >
                        <p className="truncate text-xs font-semibold text-on-surface leading-snug">
                          {project.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                          {(project.sourceLanguage && project.sourceLanguage !== 'zh') ||
                          (project.targetLanguage && project.targetLanguage !== 'vi') ? (
                            <span className="rounded-full bg-surface-highest text-on-surface px-1.5 py-0.5 text-[9px] font-mono font-semibold">
                              {formatProjectLanguageBadge(
                                project.sourceLanguage,
                                project.targetLanguage,
                              )}
                            </span>
                          ) : null}
                          {isDubbingThis ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-coral/20 text-coral px-1.5 py-0.5 text-[9px] font-semibold">
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              Đang tạo giọng
                            </span>
                          ) : hasDubbing ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-coral-container/70 text-on-coral-container px-1.5 py-0.5 text-[9px] font-semibold">
                              <Mic className="h-2.5 w-2.5" />
                              Lồng tiếng
                            </span>
                          ) : null}
                          {hasExport ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-primary-container text-primary px-1.5 py-0.5 text-[9px] font-semibold">
                              <Film className="h-2.5 w-2.5" />
                              MP4
                            </span>
                          ) : null}
                          {hasYoutubeSeo ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-accent/20 text-sky-accent px-1.5 py-0.5 text-[9px] font-semibold">
                              <Sparkles className="h-2.5 w-2.5" />
                              SEO
                            </span>
                          ) : null}
                        </div>
                        {project.status === 'failed' && project.errorMessage ? (
                          <p
                            title={project.errorMessage}
                            className="mt-1 truncate text-[10px] text-coral/90"
                          >
                            {project.errorMessage}
                          </p>
                        ) : null}
                      </button>
                    )}
                  </div>
                </div>

                {/* Compact 1-row background AI dubbing progress */}
                {isDubbingThis && dubbingJob ? (
                  <div
                    title={`Đang tạo giọng đọc AI (${dubbingJob.voiceLabel}): ${dubbingJob.done}/${dubbingJob.total} dòng`}
                    className="flex items-center gap-1.5 pt-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProject(project._id)}
                      className="flex-1 min-w-0 flex items-center gap-1.5 cursor-pointer group/dub"
                    >
                      <Mic className="h-2.5 w-2.5 text-coral shrink-0" />
                      <Progress
                        value={
                          dubbingJob.total > 0
                            ? Math.max(
                                5,
                                Math.round(
                                  (dubbingJob.done / dubbingJob.total) * 100,
                                ),
                              )
                            : 5
                        }
                        className="h-1 flex-1"
                      />
                      <span className="font-mono text-[10px] font-semibold text-coral tabular-nums shrink-0 group-hover/dub:underline">
                        {dubbingJob.done}/{dubbingJob.total}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Hủy tạo giọng đọc AI"
                      title="Hủy tạo giọng"
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelDubbingJob(project._id);
                      }}
                      className="h-4 w-4 rounded-full text-on-surface-variant hover:text-coral hover:bg-surface-highest inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ) : null}

                {/* Compact 1-row background export progress */}
                {isExportingThis && activeExportJob ? (
                  <div
                    title={activeExportJob.stage}
                    className="flex items-center gap-1.5 pt-0.5"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenExportModal
                          ? onOpenExportModal(project._id)
                          : onSelectProject(project._id)
                      }
                      className="flex-1 min-w-0 flex items-center gap-1.5 cursor-pointer group/prog"
                    >
                      <Loader2 className="h-2.5 w-2.5 animate-spin text-primary shrink-0" />
                      <Progress
                        value={activeExportJob.progress}
                        className="h-1 flex-1"
                      />
                      <span className="font-mono text-[10px] font-semibold text-primary tabular-nums shrink-0 group-hover/prog:underline">
                        {activeExportJob.progress}%
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Hủy xuất video"
                      title="Hủy xuất"
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelExport();
                      }}
                      className="h-4 w-4 rounded-full text-on-surface-variant hover:text-coral hover:bg-surface-highest inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ) : null}

                {/* Bottom row: Metadata left + unified 1-row action icons right */}
                {!isEditing ? (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/30">
                    <div className="min-w-0 flex items-center gap-1.5 text-[10px] text-on-surface-variant/80">
                      {seriesName ? (
                        <span className="truncate max-w-[95px] font-medium text-on-surface-variant">
                          {seriesName} ·
                        </span>
                      ) : null}
                      <span className="font-mono uppercase shrink-0">
                        {project.sourceFormat}
                      </span>
                      {project.updatedAt ? (
                        <span className="font-mono truncate">
                          · {formatShortDate(project.updatedAt)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {hasExport && !isExportingThis ? (
                        <>
                          <button
                            type="button"
                            disabled={previewLoadingId === project._id}
                            aria-label={`Xem trước MP4 của ${project.title}`}
                            title="Xem trước MP4 đã xuất"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handlePreviewExportedMp4(
                                project._id,
                                project.title,
                              );
                            }}
                            className="h-6 w-6 rounded-full text-on-surface-variant hover:text-primary hover:bg-surface-highest inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {previewLoadingId === project._id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Eye className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={downloadingId === project._id}
                            aria-label={`Tải xuống MP4 của ${project.title}`}
                            title="Tải xuống MP4"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDownloadExportedMp4(
                                project._id,
                                project.title,
                              );
                            }}
                            className="h-6 w-6 rounded-full text-primary hover:bg-primary hover:text-primary-foreground inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {downloadingId === project._id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        aria-label={`Đổi tên ${project.title}`}
                        title="Đổi tên"
                        onClick={() => {
                          setEditingId(project._id);
                          setEditingTitle(project.title);
                        }}
                        className="h-6 w-6 rounded-full text-on-surface-variant/80 hover:text-primary hover:bg-surface-highest inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa ${project.title}`}
                        title="Xóa dự án"
                        onClick={() => void onDeleteProject(project._id)}
                        className="h-6 w-6 rounded-full text-on-surface-variant/80 hover:text-coral hover:bg-surface-highest inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Mobile sign out */}
      <button
        type="button"
        onClick={onSignOut}
        className="mt-auto md:hidden inline-flex items-center justify-center gap-2 rounded-full bg-surface-high py-2 text-xs font-semibold text-on-surface-variant hover:text-coral cursor-pointer"
      >
        <LogOut className="h-3.5 w-3.5" />
        Đăng xuất ({userEmail})
      </button>

      {/* Quick Exported MP4 Preview Dialog right on Home */}
      <Dialog
        open={Boolean(previewExport && previewUrl)}
        onOpenChange={(next) => {
          if (!next) setPreviewExport(null);
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="shrink-0 px-5 pt-4 pb-3 pr-11 border-b border-outline-variant/60 space-y-1">
            <DialogTitle className="flex items-center gap-2 text-sm font-heading truncate">
              <Film className="size-4 text-primary shrink-0" />
              <span className="truncate">
                Xem trước: {previewExport?.projectTitle}
              </span>
            </DialogTitle>
            {previewExport ? (
              <DialogDescription className="text-[11px] font-mono">
                {previewExport.record.isSample ? 'Bản thử 10s' : 'MP4 hoàn chỉnh'} ·{' '}
                {previewExport.record.engine === 'hybrid'
                  ? `Hybrid (${previewExport.record.quality === 'high' ? 'Cao' : 'Cân bằng'})`
                  : 'ffmpeg.wasm'}{' '}
                · {(previewExport.record.size / (1024 * 1024)).toFixed(1)} MB
              </DialogDescription>
            ) : null}
          </DialogHeader>

          <div className="p-4 bg-surface-lowest flex items-center justify-center">
            {previewUrl ? (
              <video
                key={previewUrl}
                src={previewUrl}
                controls
                autoPlay
                playsInline
                className="w-full max-h-[60vh] rounded-xl bg-black"
              />
            ) : null}
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-outline-variant/60 bg-muted/40 px-5 py-3 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPreviewExport(null)}
            >
              Đóng
            </Button>
            {previewExport ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const id = previewExport.projectId;
                  setPreviewExport(null);
                  onSelectProject(id);
                }}
              >
                Mở trong Studio
              </Button>
            ) : null}
            {previewExport && previewUrl ? (
              <Button
                render={
                  <a
                    href={previewUrl}
                    download={previewExport.record.filename}
                  />
                }
              >
                <Download className="size-3.5" />
                Tải xuống
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
