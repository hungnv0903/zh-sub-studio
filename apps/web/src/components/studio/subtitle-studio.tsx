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
  BookOpen,
  Download,
  Film,
  KeyRound,
  Layers,
  Play,
  RefreshCw,
  Save,
  Search,
  Subtitles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiClient } from '@/lib/api-client';
import { extractCompressedAudio } from '@/lib/audio-extractor';
import { readByokKeys, saveByokKeys, type ByokKeys } from '@/lib/byok-storage';
import { groupIssuesByCueId, lintSubtitlesClient } from '@/lib/subtitle-linter';
import {
  TRANSLATION_PRESET_LABELS,
  type GlossaryEntry,
  type ProjectDetail,
  type ProjectStatus,
  type ProjectSummary,
  type PronounRule,
  type RewriteOption,
  type SeriesItem,
  type SubtitleCue,
  type TranslationPresetId,
} from '@/lib/types';
import { BatchTranslateDialog } from './batch-translate-dialog';
import { ByokDialog } from './byok-dialog';
import { GlossaryPanel } from './glossary-panel';
import { RewriteDialog } from './rewrite-dialog';
import { SeriesDialog } from './series-dialog';
import { SubtitleRow } from './subtitle-row';
import { UploadDialog } from './upload-dialog';
import { VideoFirstDropzone } from './video-first-dropzone';
import { VideoStudio } from './video-studio';

type QaFilter = 'all' | 'issues' | 'errors' | 'untranslated';

const STATUS_META: Record<
  ProjectStatus,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  draft: { label: 'Nháp', variant: 'outline' },
  queued: { label: 'Đang chờ', variant: 'secondary' },
  translating: { label: 'Đang dịch', variant: 'default' },
  completed: { label: 'Hoàn tất', variant: 'secondary' },
  failed: { label: 'Lỗi', variant: 'destructive' },
};

const EMPTY_ISSUES: never[] = [];

export function SubtitleStudio() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [seriesList, setSeriesList] = useState<SeriesItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [byokKeys, setByokKeys] = useState<ByokKeys>({
    geminiApiKey: '',
    groqApiKey: '',
  });
  const [activeTab, setActiveTab] = useState<string>('editor');
  const [showVideoHome, setShowVideoHome] = useState(false);
  const [videoFilesByProject, setVideoFilesByProject] = useState<
    Record<string, File>
  >({});

  // Video-first ASR pipeline states
  const [asrProcessing, setAsrProcessing] = useState(false);
  const [asrProgress, setAsrProgress] = useState(0);
  const [asrStage, setAsrStage] = useState('');
  const [asrError, setAsrError] = useState<string | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingProject, setLoadingProject] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Dialog states
  const [byokOpen, setByokOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);

  // Editing & filtering states
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [qaFilter, setQaFilter] = useState<QaFilter>('all');
  const dirtyCueIdsRef = useRef<Set<number>>(new Set());
  const fullReplaceDirtyRef = useRef(false);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [savingCues, setSavingCues] = useState(false);

  // Glossary & translation states
  const [extractingGlossary, setExtractingGlossary] = useState(false);
  const [savingGlossary, setSavingGlossary] = useState(false);
  const [startingTranslation, setStartingTranslation] = useState(false);
  const [liveProgress, setLiveProgress] = useState<{
    percent: number;
    completedChunks: number;
    totalChunks: number;
    status: ProjectStatus;
  } | null>(null);

  // Inline AI rewrite states
  const [rewriteCue, setRewriteCue] = useState<SubtitleCue | null>(null);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [rewriteLoading, setRewriteLoading] = useState(false);
  const [rewriteError, setRewriteError] = useState<string | null>(null);
  const [rewriteOptions, setRewriteOptions] = useState<RewriteOption[]>([]);

  const loadWorkspace = useCallback(async () => {
    setLoadingList(true);
    setApiError(null);
    try {
      const storedKeys = readByokKeys();
      const [nextProjects, nextSeries] = await Promise.all([
        apiClient.listProjects(),
        apiClient.listSeries(),
      ]);
      setByokKeys(storedKeys);
      setProjects(nextProjects);
      setSeriesList(nextSeries);
      setSelectedId((prev) => prev ?? nextProjects[0]?._id ?? null);
    } catch (err: unknown) {
      setByokKeys(readByokKeys());
      setApiError(
        err instanceof Error
          ? `Không kết nối được Backend API: ${err.message}`
          : 'Không kết nối được Backend API.',
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadProjectDetail = useCallback(async (id: string) => {
    setLoadingProject(true);
    setApiError(null);
    try {
      const detail = await apiClient.getProject(id);
      setActiveProject(detail);
      dirtyCueIdsRef.current.clear();
      fullReplaceDirtyRef.current = false;
      setDirtyCount(0);
      setLiveProgress(
        detail.totalChunks > 0
          ? {
              percent:
                detail.status === 'completed'
                  ? 100
                  : Math.round((detail.completedChunks / detail.totalChunks) * 100),
              completedChunks: detail.completedChunks,
              totalChunks: detail.totalChunks,
              status: detail.status,
            }
          : null,
      );
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Không tải được dự án.');
    } finally {
      setLoadingProject(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      await loadWorkspace();
      if (!active) return;
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    const timer = window.setTimeout(() => {
      void loadProjectDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedId, loadProjectDetail]);

  // Subscribe to SSE translation progress for the selected project
  useEffect(() => {
    if (!selectedId) return;

    const unsubscribe = apiClient.subscribeProjectEvents(selectedId, (event) => {
      setLiveProgress({
        percent: event.percent,
        completedChunks: event.completedChunks,
        totalChunks: event.totalChunks,
        status: event.status,
      });

      setProjects((prev) =>
        prev.map((p) =>
          p._id === event.projectId
            ? {
                ...p,
                status: event.status,
                completedChunks: event.completedChunks,
                totalChunks: event.totalChunks,
                errorMessage: event.errorMessage,
              }
            : p,
        ),
      );

      if (event.status === 'completed' || event.status === 'failed') {
        void loadProjectDetail(event.projectId);
        if (event.status === 'completed') {
          setNotice(
            event.missingIds && event.missingIds.length > 0
              ? `Hoàn tất dịch (còn thiếu ${event.missingIds.length} dòng).`
              : 'Đã dịch xong toàn bộ tập phim!',
          );
        } else if (event.errorMessage) {
          setApiError(event.errorMessage);
        }
      }
    });

    return unsubscribe;
  }, [selectedId, loadProjectDetail]);

  const handleSaveByok = (nextKeys: ByokKeys) => {
    setByokKeys(nextKeys);
    saveByokKeys(nextKeys);
    const hasAny = Boolean(nextKeys.geminiApiKey || nextKeys.groqApiKey);
    setNotice(hasAny ? 'Đã lưu API Key cá nhân trên trình duyệt.' : 'Đã xóa API Key cá nhân.');
  };

  const handleStartVideoPipeline = async (params: {
    videoFile: File;
    title?: string;
    preset: TranslationPresetId;
    seriesId?: string;
    autoTranslate: boolean;
  }) => {
    setAsrProcessing(true);
    setAsrError(null);
    setAsrProgress(5);
    setAsrStage('Chuẩn bị tách âm thanh từ video cục bộ...');
    try {
      const audioFile = await extractCompressedAudio({
        videoFile: params.videoFile,
        onProgress: (pct, stage) => {
          setAsrProgress(Math.round(pct * 0.6));
          setAsrStage(stage);
        },
      });

      setAsrProgress(70);
      setAsrStage('Đang gửi audio nén nhẹ lên Groq Whisper ASR...');
      const created = await apiClient.uploadFromAudio(
        {
          audioFile,
          title: params.title,
          preset: params.preset,
          seriesId: params.seriesId,
        },
        byokKeys.groqApiKey,
        byokKeys.geminiApiKey,
      );

      setVideoFilesByProject((prev) => ({
        ...prev,
        [created._id]: params.videoFile,
      }));
      setProjects((prev) => [created, ...prev]);
      setSelectedId(created._id);
      setActiveProject(created);
      setShowVideoHome(false);
      setActiveTab('studio');

      if (params.autoTranslate) {
        setAsrProgress(90);
        setAsrStage('Đang đẩy vào hàng đợi dịch ngữ cảnh Gemini...');
        try {
          const res = await apiClient.startTranslation(
            created._id,
            created.preset,
            byokKeys.geminiApiKey,
          );
          setLiveProgress({
            percent: 0,
            completedChunks: 0,
            totalChunks: res.totalChunks,
            status: 'queued',
          });
          setNotice(
            `Đã tạo sub gốc (${created.cues.length} dòng) và xếp hàng dịch tự động.`,
          );
        } catch (transErr: unknown) {
          setNotice(
            `Đã tạo sub gốc (${created.cues.length} dòng). Chưa tự dịch được: ${transErr instanceof Error ? transErr.message : 'thiếu Gemini key'}`,
          );
        }
      } else {
        setNotice(
          `Đã tách sub gốc (${created.cues.length} dòng). Hãy duyệt Từ điển trước khi bấm Dịch AI.`,
        );
      }

      setAsrProgress(100);
      setAsrStage('');
    } catch (err: unknown) {
      setAsrError(
        err instanceof Error ? err.message : 'Xử lý Video-first thất bại.',
      );
      setAsrStage('');
    } finally {
      setAsrProcessing(false);
    }
  };

  const handleUpload = async (params: {
    file: File;
    title?: string;
    preset: TranslationPresetId;
    seriesId?: string;
  }) => {
    const created = await apiClient.uploadProject(params);
    setProjects((prev) => [created, ...prev]);
    setSelectedId(created._id);
    setShowVideoHome(false);
    setActiveTab('editor');
    setNotice(`Đã tải "${created.title}" (${created.cues.length} dòng, bảng mã: ${created.encoding}).`);
  };

  const handleCreateSeries = async (payload: {
    title: string;
    preset: TranslationPresetId;
    pronounRules: PronounRule[];
  }) => {
    const created = await apiClient.createSeries(payload);
    setSeriesList((prev) => [created, ...prev]);
    setNotice(`Đã tạo bộ phim "${created.title}".`);
  };

  const handleDeleteProject = async (id: string) => {
    await apiClient.deleteProject(id);
    setProjects((prev) => {
      const next = prev.filter((p) => p._id !== id);
      if (selectedId === id) {
        const fallbackId = next[0]?._id ?? null;
        setSelectedId(fallbackId);
        if (!fallbackId) {
          setActiveProject(null);
        }
      }
      return next;
    });
    setNotice('Đã xóa dự án.');
  };

  const handleChangePreset = async (preset: TranslationPresetId) => {
    if (!activeProject) return;
    const updated = await apiClient.updateProjectMeta(activeProject._id, { preset });
    setActiveProject(updated);
    setProjects((prev) => prev.map((p) => (p._id === updated._id ? updated : p)));
  };

  const handleChangeVi = useCallback((cueId: number, value: string) => {
    setActiveProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cues: prev.cues.map((cue) => (cue.id === cueId ? { ...cue, vi: value } : cue)),
      };
    });
    dirtyCueIdsRef.current.add(cueId);
    setDirtyCount(dirtyCueIdsRef.current.size);
  }, []);

  const handleReplaceCues = useCallback(
    (
      nextCues: SubtitleCue[],
      changedCueIds?: number[],
      forceFullReplace: boolean = false,
    ) => {
      setActiveProject((prev) => {
        if (forceFullReplace || (prev && prev.cues.length !== nextCues.length)) {
          fullReplaceDirtyRef.current = true;
        }
        return prev ? { ...prev, cues: nextCues } : prev;
      });
      const ids = changedCueIds ?? nextCues.map((c) => c.id);
      for (const id of ids) {
        dirtyCueIdsRef.current.add(id);
      }
      setDirtyCount(dirtyCueIdsRef.current.size);
    },
    [],
  );

  const handleSaveCues = async () => {
    if (!activeProject || dirtyCueIdsRef.current.size === 0) return;
    setSavingCues(true);
    setApiError(null);
    try {
      let updated: ProjectDetail;
      let savedCount: number;
      if (fullReplaceDirtyRef.current) {
        updated = await apiClient.replaceCues(
          activeProject._id,
          activeProject.cues,
        );
        savedCount = activeProject.cues.length;
      } else {
        const updates = activeProject.cues
          .filter((cue) => dirtyCueIdsRef.current.has(cue.id))
          .map((cue) => ({
            id: cue.id,
            vi: cue.vi ?? '',
            startTime: cue.startTime,
            endTime: cue.endTime,
            startMs: cue.startMs,
            endMs: cue.endMs,
          }));
        updated = await apiClient.saveCues(activeProject._id, updates);
        savedCount = updates.length;
      }
      setActiveProject(updated);
      dirtyCueIdsRef.current.clear();
      fullReplaceDirtyRef.current = false;
      setDirtyCount(0);
      setNotice(`Đã lưu ${savedCount} dòng chỉnh sửa.`);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Lưu phụ đề thất bại.');
    } finally {
      setSavingCues(false);
    }
  };

  const handleExtractGlossary = async () => {
    if (!activeProject) return;
    setExtractingGlossary(true);
    setApiError(null);
    try {
      const result = await apiClient.extractGlossary(
        activeProject._id,
        activeProject.preset,
        byokKeys.geminiApiKey,
      );
      setActiveProject((prev) =>
        prev ? { ...prev, glossary: result.glossary } : prev,
      );
      setNotice(`Đã quét được ${result.glossary.length} mục từ điển.`);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Quét từ điển thất bại.');
    } finally {
      setExtractingGlossary(false);
    }
  };

  const handleSaveGlossary = async (
    glossary: GlossaryEntry[],
    pronounRules: PronounRule[],
  ) => {
    if (!activeProject) return;
    setSavingGlossary(true);
    setApiError(null);
    try {
      const updated = await apiClient.updateProjectMeta(activeProject._id, {
        glossary,
        pronounRules,
      });
      setActiveProject(updated);
      setNotice('Đã lưu từ điển & ma trận xưng hô.');
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Lưu từ điển thất bại.');
    } finally {
      setSavingGlossary(false);
    }
  };

  const handleStartTranslation = async () => {
    if (!activeProject) return;
    setStartingTranslation(true);
    setApiError(null);
    try {
      const res = await apiClient.startTranslation(
        activeProject._id,
        activeProject.preset,
        byokKeys.geminiApiKey,
      );
      setLiveProgress({
        percent: 0,
        completedChunks: 0,
        totalChunks: res.totalChunks,
        status: 'queued',
      });
      setActiveProject((prev) =>
        prev ? { ...prev, status: 'queued', totalChunks: res.totalChunks } : prev,
      );
      setNotice(`Đã đưa vào hàng đợi dịch (${res.totalChunks} cụm).`);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Không thể bắt đầu dịch.');
    } finally {
      setStartingTranslation(false);
    }
  };

  const handleBatchQueue = async (projectIds: string[]) => {
    setApiError(null);
    try {
      const res = await apiClient.batchTranslate(
        projectIds,
        undefined,
        byokKeys.geminiApiKey,
      );
      setNotice(`Đã xếp hàng dịch nối tiếp ${res.queuedCount} tập phim.`);
      await loadWorkspace();
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Xếp hàng batch thất bại.');
    }
  };

  const handleRequestRewrite = useCallback(
    async (cue: SubtitleCue) => {
      if (!activeProject) return;
      setRewriteCue(cue);
      setRewriteOpen(true);
      setRewriteLoading(true);
      setRewriteError(null);
      setRewriteOptions([]);

      try {
        const res = await apiClient.rewriteCue(
          activeProject._id,
          cue.id,
          activeProject.preset,
          byokKeys.geminiApiKey,
        );
        setRewriteOptions(res.options);
      } catch (err: unknown) {
        setRewriteError(
          err instanceof Error ? err.message : 'Không thể tạo gợi ý viết lại.',
        );
      } finally {
        setRewriteLoading(false);
      }
    },
    [activeProject, byokKeys.geminiApiKey],
  );

  // Instant client-side QA linter with O(1) lookup Map
  const liveIssues = useMemo(
    () => (activeProject ? lintSubtitlesClient(activeProject.cues) : []),
    [activeProject],
  );

  const issuesByCueId = useMemo(
    () => groupIssuesByCueId(liveIssues),
    [liveIssues],
  );

  const qaCounts = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const issue of liveIssues) {
      if (issue.severity === 'error') errors++;
      else warnings++;
    }
    return { errors, warnings, total: liveIssues.length };
  }, [liveIssues]);

  const filteredCues = useMemo(() => {
    if (!activeProject) return [];
    const query = deferredSearch.trim().toLowerCase();

    return activeProject.cues.filter((cue) => {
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
  }, [activeProject, deferredSearch, qaFilter, issuesByCueId]);

  const effectiveStatus = liveProgress?.status ?? activeProject?.status ?? 'draft';
  const isTranslating =
    effectiveStatus === 'queued' || effectiveStatus === 'translating';

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Top Studio Header */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Subtitles className="size-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold leading-tight">
              ZH-VN Subtitle Studio
            </h1>
            <p className="text-[11px] text-muted-foreground">
              Dịch phụ đề theo ngữ cảnh cho Content Creator
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setSeriesOpen(true)}>
            <BookOpen className="size-3.5" />
            Bộ phim
          </Button>
          <Button variant="outline" size="sm" onClick={() => setBatchOpen(true)}>
            <Layers className="size-3.5" />
            Dịch hàng loạt
          </Button>
          <Button
            variant={
              byokKeys.geminiApiKey || byokKeys.groqApiKey ? 'secondary' : 'outline'
            }
            size="sm"
            onClick={() => setByokOpen(true)}
          >
            <KeyRound className="size-3.5" />
            {byokKeys.geminiApiKey || byokKeys.groqApiKey
              ? 'BYOK: Đã gắn'
              : 'BYOK API Key'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUploadOpen(true)}
          >
            <UploadCloud className="size-3.5" />
            Tải sub (.srt/.ass)
          </Button>
          <Button size="sm" onClick={() => setShowVideoHome(true)}>
            <Film className="size-3.5" />
            Video mới (ASR)
          </Button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)]">
        {/* Sidebar: Projects List */}
        <aside className="border-b bg-muted/20 p-3 lg:border-r lg:border-b-0">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Dự án ({projects.length})
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Làm mới danh sách"
              onClick={() => void loadWorkspace()}
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </div>

          {loadingList ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Đang tải dự án...
            </p>
          ) : projects.length === 0 ? (
            <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
              Chưa có file phụ đề nào. Bấm &quot;Tải sub&quot; để bắt đầu.
            </div>
          ) : (
            <div className="space-y-1.5">
              {projects.map((project) => {
                const isSelected = project._id === selectedId;
                const statusInfo = STATUS_META[project.status];
                return (
                  <div
                    key={project._id}
                    className={`group flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                      isSelected
                        ? 'border-primary/40 bg-background shadow-xs'
                        : 'border-transparent hover:bg-muted/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowVideoHome(false);
                        setSelectedId(project._id);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-sm font-medium">
                        {project.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Badge variant={statusInfo.variant} className="h-4 px-1.5 text-[10px]">
                          {statusInfo.label}
                        </Badge>
                        <span className="font-mono text-[10px] uppercase text-muted-foreground">
                          {project.sourceFormat} · {project.encoding}
                        </span>
                      </div>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Xóa ${project.title}`}
                      className="opacity-0 transition-opacity group-hover:opacity-100"
                      onClick={() => void handleDeleteProject(project._id)}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Editor Area */}
        <main className="min-w-0 p-4">
          {apiError ? (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <span>{apiError}</span>
              <button
                type="button"
                onClick={() => setApiError(null)}
                className="font-medium underline"
              >
                Đóng
              </button>
            </div>
          ) : null}

          {notice ? (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border bg-muted/60 px-3 py-2 text-xs text-foreground">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-muted-foreground underline"
              >
                Ẩn
              </button>
            </div>
          ) : null}

          {showVideoHome || !activeProject ? (
            loadingProject && !showVideoHome ? (
              <Card className="mx-auto mt-10 max-w-md text-center">
                <CardContent className="py-10 text-sm text-muted-foreground">
                  Đang mở dự án...
                </CardContent>
              </Card>
            ) : (
              <VideoFirstDropzone
                seriesList={seriesList}
                processing={asrProcessing}
                progress={asrProgress}
                stage={asrStage}
                error={asrError}
                onStartVideoPipeline={handleStartVideoPipeline}
                onOpenSrtUpload={() => setUploadOpen(true)}
              />
            )
          ) : (
            <div className="space-y-4">
              {/* Project Action Bar */}
              <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-semibold">
                      {activeProject.title}
                    </h2>
                    <Badge variant={STATUS_META[effectiveStatus].variant}>
                      {STATUS_META[effectiveStatus].label}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {activeProject.cues.length} dòng
                    </Badge>
                    {qaCounts.total > 0 ? (
                      <Badge
                        variant={qaCounts.errors > 0 ? 'destructive' : 'outline'}
                        className="gap-1 text-[11px]"
                      >
                        <AlertTriangle className="size-3" />
                        {qaCounts.errors} lỗi · {qaCounts.warnings} cảnh báo
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    File gốc: {activeProject.originalFilename} · Bảng mã phát hiện:{' '}
                    <span className="font-mono">{activeProject.encoding}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={activeProject.preset}
                    onValueChange={(value) => {
                      if (value) {
                        void handleChangePreset(value as TranslationPresetId);
                      }
                    }}
                  >
                    <SelectTrigger className="w-48">
                      <SelectValue />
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

                  <Button
                    size="sm"
                    disabled={startingTranslation || isTranslating}
                    onClick={handleStartTranslation}
                  >
                    <Play className="size-3.5" />
                    {isTranslating ? 'Đang dịch...' : 'Dịch AI'}
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={savingCues || dirtyCount === 0}
                    onClick={handleSaveCues}
                  >
                    <Save className="size-3.5" />
                    {savingCues
                      ? 'Đang lưu...'
                      : dirtyCount > 0
                        ? `Lưu (${dirtyCount})`
                        : 'Đã lưu'}
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={apiClient.getExportUrl(activeProject._id, 'srt')}
                        download
                      />
                    }
                  >
                    <Download className="size-3.5" />
                    .SRT
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={apiClient.getExportUrl(activeProject._id, 'ass')}
                        download
                      />
                    }
                  >
                    <Download className="size-3.5" />
                    .ASS
                  </Button>
                </div>
              </div>

              {/* Live SSE Progress Bar */}
              {liveProgress && (isTranslating || liveProgress.percent > 0) ? (
                <div className="space-y-1.5 rounded-xl border bg-muted/30 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {effectiveStatus === 'completed'
                        ? 'Tiến độ dịch hoàn tất'
                        : effectiveStatus === 'failed'
                          ? 'Dịch gặp lỗi'
                          : 'Đang dịch nền qua BullMQ (SSE realtime)'}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {liveProgress.completedChunks}/{liveProgress.totalChunks} cụm ·{' '}
                      {liveProgress.percent}%
                    </span>
                  </div>
                  <Progress value={liveProgress.percent} />
                </div>
              ) : null}

              {/* Workspace Tabs */}
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList>
                  <TabsTrigger value="studio">
                    Studio Video (CapCut)
                  </TabsTrigger>
                  <TabsTrigger value="editor">
                    Biên tập song song ({activeProject.cues.length})
                  </TabsTrigger>
                  <TabsTrigger value="glossary">
                    Từ điển & Xưng hô ({activeProject.glossary.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="editor" className="mt-3 space-y-3">
                  {/* Filter & Search Bar */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative w-full sm:max-w-xs">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        placeholder="Tìm theo #id, chữ Hán, tiếng Việt..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-8"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ['all', 'Tất cả'],
                          ['issues', `Có cảnh báo (${qaCounts.total})`],
                          ['errors', `Lỗi nghiêm trọng (${qaCounts.errors})`],
                          ['untranslated', 'Chưa dịch'],
                        ] as Array<[QaFilter, string]>
                      ).map(([filterKey, label]) => (
                        <Button
                          key={filterKey}
                          variant={qaFilter === filterKey ? 'default' : 'outline'}
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => setQaFilter(filterKey)}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Side-by-side Table */}
                  <div className="overflow-hidden rounded-xl border bg-card">
                    <div className="hidden grid-cols-[120px_minmax(0,1fr)_minmax(0,1.25fr)_110px] gap-2 border-b bg-muted/50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground md:grid">
                      <span>Thời gian</span>
                      <span>Tiếng Trung gốc</span>
                      <span>Bản dịch tiếng Việt (QA trực tiếp)</span>
                      <span className="text-center">AI Rewrite</span>
                    </div>
                    {filteredCues.length === 0 ? (
                      <div className="py-10 text-center text-xs text-muted-foreground">
                        Không có dòng phụ đề nào khớp bộ lọc.
                      </div>
                    ) : (
                      <div className="max-h-[65vh] overflow-y-auto">
                        {filteredCues.map((cue) => (
                          <SubtitleRow
                            key={cue.id}
                            cue={cue}
                            issues={issuesByCueId.get(cue.id) ?? EMPTY_ISSUES}
                            onChangeVi={handleChangeVi}
                            onRequestRewrite={handleRequestRewrite}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="studio" className="mt-3">
                  <VideoStudio
                    projectTitle={activeProject.title}
                    cues={activeProject.cues}
                    externalVideoFile={videoFilesByProject[activeProject._id] ?? null}
                    geminiApiKey={byokKeys.geminiApiKey}
                    onSelectLocalVideo={(file) => {
                      setVideoFilesByProject((prev) => ({
                        ...prev,
                        [activeProject._id]: file,
                      }));
                    }}
                    onReplaceCues={handleReplaceCues}
                  />
                </TabsContent>

                <TabsContent value="glossary" className="mt-3">
                  <GlossaryPanel
                    key={`${activeProject._id}-${activeProject.glossary.length}-${activeProject.pronounRules.length}`}
                    glossary={activeProject.glossary}
                    pronounRules={activeProject.pronounRules}
                    extracting={extractingGlossary}
                    saving={savingGlossary}
                    onExtract={handleExtractGlossary}
                    onSave={handleSaveGlossary}
                  />
                </TabsContent>
              </Tabs>
            </div>
          )}
        </main>
      </div>

      {/* Dialogs */}
      <ByokDialog
        key={`byok-${byokOpen}-${byokKeys.geminiApiKey}-${byokKeys.groqApiKey}`}
        open={byokOpen}
        onOpenChange={setByokOpen}
        keys={byokKeys}
        onSave={handleSaveByok}
      />
      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        seriesList={seriesList}
        onUpload={handleUpload}
      />
      <SeriesDialog
        open={seriesOpen}
        onOpenChange={setSeriesOpen}
        onCreateSeries={handleCreateSeries}
      />
      <BatchTranslateDialog
        key={`batch-${batchOpen}`}
        open={batchOpen}
        onOpenChange={setBatchOpen}
        projects={projects}
        onQueueBatch={handleBatchQueue}
      />
      <RewriteDialog
        open={rewriteOpen}
        onOpenChange={setRewriteOpen}
        cue={rewriteCue}
        loading={rewriteLoading}
        error={rewriteError}
        options={rewriteOptions}
        onApply={(text) => {
          if (rewriteCue) {
            handleChangeVi(rewriteCue.id, text);
          }
        }}
      />
    </div>
  );
}
