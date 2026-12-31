'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CloudCheck,
  Film,
  FolderOpen,
  Info,
  KeyRound,
  Layers,
  Loader2,
  PlusCircle,
  Save,
  UploadCloud,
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
import {
  apiClient,
  setUnauthorizedHandler,
} from '@/lib/api-client';
import { extractCompressedAudio } from '@/lib/audio-extractor';
import {
  clearAuthSession,
  readAuthSession,
  saveAuthSession,
} from '@/lib/auth-storage';
import { readByokKeys, saveByokKeys, type ByokKeys } from '@/lib/byok-storage';
import { useDownloadQueueStore } from '@/lib/download-queue-store';
import { useDubbingManagerStore } from '@/lib/dubbing-manager';
import { useEditorStyleStore } from '@/lib/editor-store';
import { useExportManagerStore } from '@/lib/export-manager';
import { useStudioHistoryStore } from '@/lib/studio-history';
import {
  deleteLocalVideoForProject,
  loadLocalVideoForProject,
  saveLocalVideoForProject,
} from '@/lib/local-media-store';
import { groupIssuesByCueId, lintSubtitlesClient } from '@/lib/subtitle-linter';
import { autoSplitLongCues } from '@/lib/subtitle-time';

const ACTIVE_PROJECT_KEY = 'busub:active-project-id:v1';
const CUES_DRAFT_PREFIX = 'busub:cues-draft:v1:';

interface PersistedCuesDraft {
  cues: SubtitleCue[];
  dirtyIds: number[];
  fullReplace: boolean;
}

function readActiveProjectId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

function writeActiveProjectId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.localStorage.setItem(ACTIVE_PROJECT_KEY, id);
    else window.localStorage.removeItem(ACTIVE_PROJECT_KEY);
  } catch {
    // Ignore storage errors
  }
}

function writeCuesDraft(projectId: string, draft: PersistedCuesDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${CUES_DRAFT_PREFIX}${projectId}`,
      JSON.stringify(draft),
    );
  } catch {
    // Ignore quota errors
  }
}

function readCuesDraft(projectId: string): PersistedCuesDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CUES_DRAFT_PREFIX}${projectId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedCuesDraft>;
    if (!Array.isArray(parsed.cues) || !Array.isArray(parsed.dirtyIds)) return null;
    return {
      cues: parsed.cues,
      dirtyIds: parsed.dirtyIds,
      fullReplace: Boolean(parsed.fullReplace),
    };
  } catch {
    return null;
  }
}

function clearCuesDraft(projectId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${CUES_DRAFT_PREFIX}${projectId}`);
  } catch {
    // Ignore errors
  }
}
import {
  formatProjectLanguageBadge,
  type AuthResponse,
  type AuthUser,
  type GlossaryEntry,
  type ProjectDetail,
  type ProjectStatus,
  type ProjectSummary,
  type PronounRule,
  type RewriteOption,
  type SeriesItem,
  type SourceLanguage,
  type SubtitleCue,
  type TargetLanguage,
  type TranslationPresetId,
} from '@/lib/types';
import { AuthScreen } from './auth-screen';
import { BatchTranslateDialog } from './batch-translate-dialog';
import { BuSubLogo } from './busub-logo';
import { ByokDialog } from './byok-dialog';
import { ProjectLibraryPanel } from './project-library-panel';
import { RewriteDialog } from './rewrite-dialog';
import { SeriesDialog } from './series-dialog';
import { StudioNleWorkspace } from './studio-nle-workspace';
import { UploadDialog } from './upload-dialog';
import { UserAvatarMenu } from './user-avatar-menu';
import { VideoFirstDropzone } from './video-first-dropzone';

const STATUS_META: Record<
  ProjectStatus,
  { label: string; className: string }
> = {
  draft: {
    label: 'Nháp',
    className: 'bg-surface-high text-on-surface-variant',
  },
  queued: {
    label: 'Đang chờ',
    className: 'bg-sky-accent/15 text-sky-accent',
  },
  translating: {
    label: 'Đang dịch',
    className: 'bg-primary-container text-on-primary-container',
  },
  completed: {
    label: 'Hoàn tất',
    className: 'bg-success/15 text-success',
  },
  failed: {
    label: 'Lỗi',
    className: 'bg-coral-container text-on-coral-container',
  },
};

export function SubtitleStudio() {
  // Authentication states
  const [authChecking, setAuthChecking] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Workspace states
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [seriesList, setSeriesList] = useState<SeriesItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [byokKeys, setByokKeys] = useState<ByokKeys>({
    geminiApiKey: '',
    groqApiKey: '',
  });
  const [showVideoHome, setShowVideoHome] = useState(false);
  const [videoFilesByProject, setVideoFilesByProject] = useState<
    Record<string, File>
  >({});
  const [burnTriggerSeq, setBurnTriggerSeq] = useState(0);
  const [saveBeforeExportOpen, setSaveBeforeExportOpen] = useState(false);

  // Video-first ASR pipeline states
  const [asrProcessing, setAsrProcessing] = useState(false);
  const [asrProgress, setAsrProgress] = useState(0);
  const [asrStage, setAsrStage] = useState('');
  const [asrError, setAsrError] = useState<string | null>(null);

  const [loadingList, setLoadingList] = useState(false);
  const [loadingProject, setLoadingProject] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Auto-hide toast notifications so they never linger or push the layout
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!apiError) return;
    const timer = window.setTimeout(() => setApiError(null), 6000);
    return () => window.clearTimeout(timer);
  }, [apiError]);

  // Dialog states
  const [byokOpen, setByokOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);

  // Editing & dirty state tracking
  const dirtyCueIdsRef = useRef<Set<number>>(new Set());
  const fullReplaceDirtyRef = useRef(false);
  const activeCuesRef = useRef<SubtitleCue[]>([]);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [savingCues, setSavingCues] = useState(false);
  const [resegmentingCues, setResegmentingCues] = useState(false);
  const [hasSavedCurrent, setHasSavedCurrent] = useState(false);
  const studioDirty = useEditorStyleStore((s) => s.dirty);
  const activeExportJob = useExportManagerStore((s) => s.activeJob);
  const hasActiveSocialDownload = useDownloadQueueStore((s) =>
    s.tasks.some((t) => t.status === 'downloading' || t.status === 'queued'),
  );
  const hasActiveDubbing = useDubbingManagerStore((s) =>
    Object.values(s.jobsByProject).some((j) => j.status === 'running'),
  );
  const lastDubbingNotification = useDubbingManagerStore(
    (s) => s.lastNotification,
  );
  const dismissDubbingNotification = useDubbingManagerStore(
    (s) => s.dismissNotification,
  );
  const lastCompletedExport = useExportManagerStore((s) => s.lastCompleted);
  const lastExportError = useExportManagerStore((s) => s.lastError);
  const dismissCompletedExport = useExportManagerStore((s) => s.dismissCompleted);
  const dismissExportError = useExportManagerStore((s) => s.dismissError);

  // Warn before accidental reload while a background MP4 export, AI dubbing, or social download is running
  useEffect(() => {
    if (!activeExportJob && !hasActiveSocialDownload && !hasActiveDubbing) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [activeExportJob, hasActiveSocialDownload, hasActiveDubbing]);

  // Surface background AI dubbing completion / error via top-center toast
  useEffect(() => {
    if (!lastDubbingNotification || lastDubbingNotification.dismissed) return;
    const timer = window.setTimeout(() => {
      setNotice(lastDubbingNotification.message);
      dismissDubbingNotification();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [lastDubbingNotification, dismissDubbingNotification]);

  // Surface background export completion / failure via the top-center auto-dismiss toast
  useEffect(() => {
    if (!lastCompletedExport || lastCompletedExport.dismissed) return;
    const timer = window.setTimeout(() => {
      setNotice(
        `Đã xuất xong MP4: "${lastCompletedExport.projectTitle}" (${(lastCompletedExport.record.size / (1024 * 1024)).toFixed(1)} MB).`,
      );
      dismissCompletedExport();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [lastCompletedExport, dismissCompletedExport]);

  useEffect(() => {
    if (!lastExportError || lastExportError.dismissed) return;
    const timer = window.setTimeout(() => {
      setApiError(
        `Xuất "${lastExportError.projectTitle}" lỗi: ${lastExportError.message}`,
      );
      dismissExportError();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [lastExportError, dismissExportError]);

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

  const handleSignOut = useCallback((reason?: string) => {
    clearAuthSession();
    setCurrentUser(null);
    setProjects([]);
    setSeriesList([]);
    setSelectedId(null);
    setActiveProject(null);
    setShowVideoHome(false);
    setLiveProgress(null);
    setNotice(null);
    setApiError(null);
    setAuthNotice(reason ?? null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      handleSignOut('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    });
    return () => setUnauthorizedHandler(null);
  }, [handleSignOut]);

  // Verify stored JWT session on startup
  useEffect(() => {
    let active = true;
    const verify = async () => {
      const stored = readAuthSession();
      if (!stored) {
        if (active) setAuthChecking(false);
        return;
      }
      try {
        const profile = await apiClient.me();
        if (!active) return;
        saveAuthSession(
          { token: stored.token, user: profile },
          stored.remember ?? true,
        );
        setCurrentUser(profile);
      } catch {
        if (!active) return;
        clearAuthSession();
        setCurrentUser(null);
      } finally {
        if (active) setAuthChecking(false);
      }
    };
    void verify();
    return () => {
      active = false;
    };
  }, []);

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
      const storedId = readActiveProjectId();
      if (storedId && nextProjects.some((p) => p._id === storedId)) {
        setSelectedId((prev) =>
          prev && nextProjects.some((p) => p._id === prev) ? prev : storedId,
        );
      } else {
        // Stay on Home if no active project is remembered
        setShowVideoHome(true);
        setSelectedId(null);
        setActiveProject(null);
      }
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
      writeActiveProjectId(id);
      useEditorStyleStore.getState().loadForProject(id, detail.studioConfig);

      // Restore unsaved cue edits draft if user reloaded before clicking Save
      const draft = readCuesDraft(id);
      if (draft && draft.dirtyIds.length > 0) {
        setActiveProject({ ...detail, cues: draft.cues });
        dirtyCueIdsRef.current = new Set(draft.dirtyIds);
        fullReplaceDirtyRef.current = draft.fullReplace;
        setDirtyCount(draft.dirtyIds.length);
        setHasSavedCurrent(false);
      } else {
        setActiveProject(detail);
        dirtyCueIdsRef.current.clear();
        fullReplaceDirtyRef.current = false;
        setDirtyCount(0);
        setHasSavedCurrent(false);
      }

      // Restore persisted local video File from IndexedDB (100% client-side)
      void loadLocalVideoForProject(id).then((savedFile) => {
        if (!savedFile) return;
        setVideoFilesByProject((prev) =>
          prev[id] ? prev : { ...prev, [id]: savedFile },
        );
      });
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

  // Load workspace once authenticated
  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setTimeout(() => {
      void loadWorkspace();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUser, loadWorkspace]);

  // Fetch active project detail whenever selection changes
  useEffect(() => {
    if (!currentUser || !selectedId) return;
    const timer = window.setTimeout(() => {
      void loadProjectDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUser, selectedId, loadProjectDetail]);

  // Subscribe to SSE translation progress
  useEffect(() => {
    if (!currentUser || !selectedId) return;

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
  }, [currentUser, selectedId, loadProjectDetail]);

  const goToHome = useCallback(() => {
    writeActiveProjectId(null);
    setShowVideoHome(true);
  }, []);

  const handleAuthenticated = (
    session: AuthResponse,
    rememberMe: boolean = true,
  ) => {
    saveAuthSession(session, rememberMe);
    setAuthNotice(null);
    setCurrentUser(session.user);
    goToHome();
  };

  const handleSaveByok = (nextKeys: ByokKeys) => {
    setByokKeys(nextKeys);
    saveByokKeys(nextKeys);
    const hasAny = Boolean(nextKeys.geminiApiKey || nextKeys.groqApiKey);
    setNotice(
      hasAny ? 'Đã lưu API Key cá nhân trên trình duyệt.' : 'Đã xóa API Key cá nhân.',
    );
  };

  const handleStartVideoPipeline = async (params: {
    videoFile: File;
    title?: string;
    preset: TranslationPresetId;
    sourceLanguage: SourceLanguage;
    targetLanguage: TargetLanguage;
    seriesId?: string;
    autoTranslate: boolean;
  }): Promise<string | undefined> => {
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
      setAsrStage('Đang tách lời (ASR) & ngắt câu thông minh bằng AI...');
      const created = await apiClient.uploadFromAudio(
        {
          audioFile,
          title: params.title,
          preset: params.preset,
          sourceLanguage: params.sourceLanguage,
          targetLanguage: params.targetLanguage,
          seriesId: params.seriesId,
        },
        byokKeys.groqApiKey,
        byokKeys.geminiApiKey,
      );

      setVideoFilesByProject((prev) => ({
        ...prev,
        [created._id]: params.videoFile,
      }));
      void saveLocalVideoForProject(created._id, params.videoFile);
      writeActiveProjectId(created._id);
      useEditorStyleStore.getState().loadForProject(created._id);
      setProjects((prev) => [created, ...prev]);
      setSelectedId(created._id);
      setActiveProject(created);
      setShowVideoHome(false);

      if (params.targetLanguage === 'none') {
        setNotice(
          `Đã tạo phụ đề gốc thông minh (${created.cues.length} dòng · ${formatProjectLanguageBadge(created.sourceLanguage, created.targetLanguage)}). Sẵn sàng chỉnh sửa & xuất MP4!`,
        );
      } else if (params.autoTranslate) {
        setAsrProgress(90);
        setAsrStage(
          params.targetLanguage === 'en-US'
            ? 'Đang đẩy vào hàng đợi dịch Tiếng Anh-Mỹ (en-US)...'
            : 'Đang đẩy vào hàng đợi dịch ngữ cảnh Gemini...',
        );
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
      return created._id;
    } catch (err: unknown) {
      setAsrError(
        err instanceof Error ? err.message : 'Xử lý Video-first thất bại.',
      );
      return undefined;
    } finally {
      setAsrProcessing(false);
    }
  };

  const handleUpload = async (params: {
    file: File;
    title?: string;
    preset: TranslationPresetId;
    sourceLanguage: SourceLanguage;
    targetLanguage: TargetLanguage;
    seriesId?: string;
  }) => {
    const created = await apiClient.uploadProject(params);
    setProjects((prev) => [created, ...prev]);
    setSelectedId(created._id);
    setShowVideoHome(false);
    setNotice(
      `Đã tải "${created.title}" (${created.cues.length} dòng, bảng mã: ${created.encoding}).`,
    );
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
    clearCuesDraft(id);
    useEditorStyleStore.getState().clearProjectDraft(id);
    useDownloadQueueStore.getState().unlinkProject(id);
    useDubbingManagerStore.getState().clearProjectJob(id);
    void deleteLocalVideoForProject(id);
    setProjects((prev) => {
      const next = prev.filter((p) => p._id !== id);
      if (selectedId === id) {
        const fallbackId = next[0]?._id ?? null;
        setSelectedId(fallbackId);
        writeActiveProjectId(fallbackId);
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

  useEffect(() => {
    activeCuesRef.current = activeProject?.cues ?? [];
  }, [activeProject?.cues]);

  const handleChangeVi = useCallback((cueId: number, value: string) => {
    const beforeCues = activeCuesRef.current;
    dirtyCueIdsRef.current.add(cueId);
    setDirtyCount(dirtyCueIdsRef.current.size);
    setHasSavedCurrent(false);
    setActiveProject((prev) => {
      if (!prev) return prev;
      const nextCues = prev.cues.map((cue) =>
        cue.id === cueId ? { ...cue, vi: value } : cue,
      );
      activeCuesRef.current = nextCues;
      useStudioHistoryStore.getState().recordCuesChange({
        before: beforeCues.length > 0 ? beforeCues : prev.cues,
        after: nextCues,
        label: `Sửa phụ đề #${cueId}`,
        mergeKey: `cue-text-${cueId}`,
      });
      writeCuesDraft(prev._id, {
        cues: nextCues,
        dirtyIds: Array.from(dirtyCueIdsRef.current),
        fullReplace: fullReplaceDirtyRef.current,
      });
      return { ...prev, cues: nextCues };
    });
  }, []);

  const handleReplaceCues = useCallback(
    (
      nextCues: SubtitleCue[],
      changedCueIds?: number[],
      forceFullReplace: boolean = false,
      historyLabel?: string,
    ) => {
      const beforeCues = activeCuesRef.current;
      const ids = changedCueIds ?? nextCues.map((c) => c.id);
      for (const id of ids) {
        dirtyCueIdsRef.current.add(id);
      }
      setDirtyCount(dirtyCueIdsRef.current.size);
      setHasSavedCurrent(false);
      setActiveProject((prev) => {
        if (!prev) return prev;
        if (forceFullReplace || prev.cues.length !== nextCues.length) {
          fullReplaceDirtyRef.current = true;
        }
        activeCuesRef.current = nextCues;
        useStudioHistoryStore.getState().recordCuesChange({
          before: beforeCues.length > 0 ? beforeCues : prev.cues,
          after: nextCues,
          label: historyLabel ?? 'Chỉnh phụ đề / Timeline',
        });
        writeCuesDraft(prev._id, {
          cues: nextCues,
          dirtyIds: Array.from(dirtyCueIdsRef.current),
          fullReplace: fullReplaceDirtyRef.current,
        });
        return { ...prev, cues: nextCues };
      });
    },
    [],
  );

  const handleRestoreCuesFromHistory = useCallback((restoredCues: SubtitleCue[]) => {
    setHasSavedCurrent(false);
    setActiveProject((prev) => {
      if (!prev) return prev;
      const prevById = new Map(prev.cues.map((c) => [c.id, c]));
      const lengthOrIdsChanged =
        prev.cues.length !== restoredCues.length ||
        restoredCues.some((c, idx) => prev.cues[idx]?.id !== c.id);
      if (lengthOrIdsChanged) {
        fullReplaceDirtyRef.current = true;
        for (const c of restoredCues) {
          dirtyCueIdsRef.current.add(c.id);
        }
      } else {
        for (const c of restoredCues) {
          const old = prevById.get(c.id);
          if (
            !old ||
            old.vi !== c.vi ||
            old.zh !== c.zh ||
            old.startMs !== c.startMs ||
            old.endMs !== c.endMs ||
            Boolean(old.disabled) !== Boolean(c.disabled)
          ) {
            dirtyCueIdsRef.current.add(c.id);
          }
        }
      }
      setDirtyCount(dirtyCueIdsRef.current.size);
      activeCuesRef.current = restoredCues;
      writeCuesDraft(prev._id, {
        cues: restoredCues,
        dirtyIds: Array.from(dirtyCueIdsRef.current),
        fullReplace: fullReplaceDirtyRef.current,
      });
      return { ...prev, cues: restoredCues };
    });
  }, []);

  const handleToggleCueDisabled = useCallback((cueId: number) => {
    const beforeCues = activeCuesRef.current;
    dirtyCueIdsRef.current.add(cueId);
    setDirtyCount(dirtyCueIdsRef.current.size);
    setHasSavedCurrent(false);
    setActiveProject((prev) => {
      if (!prev) return prev;
      const target = prev.cues.find((c) => c.id === cueId);
      const nextDisabled = !target?.disabled;
      const nextCues = prev.cues.map((cue) =>
        cue.id === cueId ? { ...cue, disabled: nextDisabled } : cue,
      );
      activeCuesRef.current = nextCues;
      useStudioHistoryStore.getState().recordCuesChange({
        before: beforeCues.length > 0 ? beforeCues : prev.cues,
        after: nextCues,
        label: nextDisabled ? `Bỏ qua phụ đề #${cueId}` : `Bật lại phụ đề #${cueId}`,
      });
      writeCuesDraft(prev._id, {
        cues: nextCues,
        dirtyIds: Array.from(dirtyCueIdsRef.current),
        fullReplace: fullReplaceDirtyRef.current,
      });
      return { ...prev, cues: nextCues };
    });
  }, []);

  const handleSmartResegmentCues = async () => {
    if (!activeProject || resegmentingCues) return;
    const beforeCues =
      activeCuesRef.current.length > 0
        ? activeCuesRef.current
        : activeProject.cues;
    setResegmentingCues(true);
    setApiError(null);
    try {
      const res = await apiClient.resegmentProject(
        activeProject._id,
        byokKeys.geminiApiKey,
      );
      if (!res.applied) {
        setNotice(
          'AI không tìm thấy điểm ngắt mới tốt hơn (hoặc thiếu Gemini API key).',
        );
        return;
      }
      useStudioHistoryStore.getState().recordCuesChange({
        before: beforeCues,
        after: res.project.cues,
        label: 'Ngắt câu thông minh (AI)',
      });
      setActiveProject(res.project);
      setProjects((prev) =>
        prev.map((p) => (p._id === res.project._id ? res.project : p)),
      );
      clearCuesDraft(activeProject._id);
      dirtyCueIdsRef.current.clear();
      fullReplaceDirtyRef.current = false;
      setDirtyCount(0);
      setHasSavedCurrent(!useEditorStyleStore.getState().dirty);
      setNotice(
        res.project.targetLanguage === 'none'
          ? `Đã ngắt câu thông minh AI (${res.beforeCount} → ${res.afterCount} dòng) chuẩn dấu câu & mốc thời gian!`
          : `Đã ngắt câu thông minh AI (${res.beforeCount} → ${res.afterCount} dòng). Bấm "Dịch AI" để dịch khớp từng câu mới!`,
      );
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Ngắt câu thông minh AI thất bại.',
      );
    } finally {
      setResegmentingCues(false);
    }
  };

  const handleChangeTargetLanguage = async (nextTarget: TargetLanguage) => {
    if (!activeProject) return;
    try {
      const updated = await apiClient.updateProjectMeta(activeProject._id, {
        targetLanguage: nextTarget,
      });
      setActiveProject((prev) =>
        prev
          ? {
              ...prev,
              targetLanguage: updated.targetLanguage,
              lintIssues: updated.lintIssues,
            }
          : prev,
      );
      setProjects((prev) =>
        prev.map((p) =>
          p._id === updated._id
            ? { ...p, targetLanguage: updated.targetLanguage }
            : p,
        ),
      );
      setNotice(
        nextTarget === 'en-US'
          ? 'Đã chuyển đích sang Tiếng Anh-Mỹ (en-US). Bấm "Dịch AI" để dịch sang tiếng Anh.'
          : nextTarget === 'none'
            ? 'Đã chuyển sang chế độ Phụ đề gốc (Không dịch).'
            : 'Đã chuyển đích sang Tiếng Việt.',
      );
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Không đổi được ngôn ngữ đích.',
      );
    }
  };

  const handleAutoSplitLongCues = async () => {
    if (!activeProject) return;
    const { cues: nextCues, splitCount } = autoSplitLongCues(
      activeProject.cues,
      16,
      4000,
    );
    if (splitCount === 0) {
      setNotice('Tất cả dòng phụ đề đã ngắn gọn, không cần tách thêm.');
      return;
    }

    setSavingCues(true);
    setApiError(null);
    try {
      const updated = await apiClient.replaceCues(activeProject._id, nextCues);
      setActiveProject(updated);
      clearCuesDraft(activeProject._id);
      dirtyCueIdsRef.current.clear();
      fullReplaceDirtyRef.current = false;
      setDirtyCount(0);
      setHasSavedCurrent(!useEditorStyleStore.getState().dirty);
      setNotice(
        `Đã tách ${splitCount} đoạn dài thành ${nextCues.length} dòng ngắn. Bấm "Dịch AI" để dịch khớp từng câu!`,
      );
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Tách câu tự động thất bại.');
    } finally {
      setSavingCues(false);
    }
  };

  const handleSaveCues = async (): Promise<boolean> => {
    if (!activeProject) return false;
    const hasCueChanges = dirtyCueIdsRef.current.size > 0;
    const hasStyleChanges = useEditorStyleStore.getState().dirty;

    if (!hasCueChanges && !hasStyleChanges) {
      setHasSavedCurrent(true);
      setNotice('Không có thay đổi mới — tất cả đã được lưu.');
      return true;
    }

    setSavingCues(true);
    setApiError(null);
    try {
      let updated: ProjectDetail = activeProject;
      let savedCueCount = 0;

      if (hasCueChanges) {
        if (fullReplaceDirtyRef.current) {
          updated = await apiClient.replaceCues(
            activeProject._id,
            activeProject.cues,
          );
          savedCueCount = activeProject.cues.length;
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
              disabled: Boolean(cue.disabled),
            }));
          updated = await apiClient.saveCues(activeProject._id, updates);
          savedCueCount = updates.length;
        }
        clearCuesDraft(activeProject._id);
        dirtyCueIdsRef.current.clear();
        fullReplaceDirtyRef.current = false;
        setDirtyCount(0);
      }

      if (hasStyleChanges) {
        const snapshot = useEditorStyleStore.getState().getSnapshot();
        updated = await apiClient.updateProjectMeta(activeProject._id, {
          studioConfig: snapshot,
        });
        useEditorStyleStore.getState().markSaved();
      }

      setActiveProject(updated);
      setHasSavedCurrent(true);

      if (hasCueChanges && hasStyleChanges) {
        setNotice(`Đã lưu ${savedCueCount} dòng phụ đề và cấu hình giao diện.`);
      } else if (hasStyleChanges) {
        setNotice('Đã lưu cấu hình giao diện & hiệu ứng lên server.');
      } else {
        setNotice(`Đã lưu ${savedCueCount} dòng chỉnh sửa.`);
      }
      return true;
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Lưu thay đổi thất bại.');
      return false;
    } finally {
      setSavingCues(false);
    }
  };

  const handleRenameProject = async (projectId: string, newTitle: string) => {
    setApiError(null);
    try {
      const updated = await apiClient.updateProjectMeta(projectId, {
        title: newTitle,
      });
      setProjects((prev) =>
        prev.map((item) =>
          item._id === projectId ? { ...item, title: updated.title } : item,
        ),
      );
      setActiveProject((prev) =>
        prev && prev._id === projectId ? { ...prev, title: updated.title } : prev,
      );
      setNotice(`Đã đổi tên dự án thành "${updated.title}".`);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Đổi tên dự án thất bại.');
    }
  };

  const handleRequestExport = () => {
    const isExportingThis = Boolean(
      activeProject && activeExportJob?.cacheProjectKey === activeProject._id,
    );
    if (!isExportingThis && (dirtyCount > 0 || studioDirty)) {
      setSaveBeforeExportOpen(true);
      return;
    }
    setBurnTriggerSeq((s) => s + 1);
  };

  const handleOpenExportFromPill = useCallback((projectId?: string) => {
    if (!projectId) return;
    setShowVideoHome(false);
    setSelectedId(projectId);
    useExportManagerStore.getState().requestOpenModal(projectId);
  }, []);

  const handleConfirmSaveAndExport = async () => {
    const saved = await handleSaveCues();
    if (saved) {
      setSaveBeforeExportOpen(false);
      setBurnTriggerSeq((s) => s + 1);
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

  // Live QA linter
  const liveIssues = useMemo(
    () =>
      activeProject
        ? lintSubtitlesClient(
            activeProject.cues,
            42,
            20,
            activeProject.targetLanguage === 'none',
          )
        : [],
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

  const effectiveStatus = liveProgress?.status ?? activeProject?.status ?? 'draft';
  const isTranslating =
    effectiveStatus === 'queued' || effectiveStatus === 'translating';
  const isHomeView = showVideoHome || !activeProject;
  const hasByok = Boolean(byokKeys.geminiApiKey || byokKeys.groqApiKey);

  // Auth loading screen
  if (authChecking) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex flex-col items-center justify-center gap-4">
        <BuSubLogo size="lg" />
        <div className="flex items-center gap-2 text-xs text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Đang kiểm tra phiên đăng nhập...
        </div>
      </div>
    );
  }

  // Required Auth gate
  if (!currentUser) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        initialNotice={authNotice}
      />
    );
  }

  return (
    <div
      className={
        isHomeView
          ? 'min-h-screen flex flex-col bg-surface text-on-surface'
          : 'h-screen overflow-hidden flex flex-col bg-surface text-on-surface'
      }
    >
      {/* Top BuSub Studio Header */}
      <header
        className={`shrink-0 sticky top-0 z-30 bg-surface-low border-b border-outline-variant/60 flex flex-wrap items-center justify-between gap-2 ${
          isHomeView ? 'px-4 lg:px-5 py-2.5' : 'px-3 py-1.5'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={goToHome}
            className="text-left cursor-pointer"
            title="Về trang chủ BuSub"
          >
            <BuSubLogo
              subtitle={
                isHomeView
                  ? 'Dịch phụ đề theo ngữ cảnh cho Content Creator'
                  : `NLE Workspace · ${activeProject?.title ?? ''}`
              }
            />
          </button>
        </div>

        <nav
          aria-label="Thanh công cụ chính"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setSeriesOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Bộ phim ({seriesList.length})
          </button>

          <button
            type="button"
            onClick={() => setBatchOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" />
            Dịch hàng loạt
          </button>

          <button
            type="button"
            onClick={() => setByokOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
          >
            <KeyRound
              className={`h-3.5 w-3.5 ${hasByok ? 'text-primary' : 'text-on-surface-variant'}`}
            />
            {hasByok ? 'BYOK: Đã gắn' : 'BYOK Key'}
          </button>

          {isHomeView ? (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              Tải sub (.srt/.ass)
            </button>
          ) : (
            <button
              type="button"
              onClick={goToHome}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-highest transition-colors cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Video mới
            </button>
          )}

          {!isHomeView && activeProject ? (
            <>
              {dirtyCount === 0 && !studioDirty && hasSavedCurrent ? (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface-high text-success px-3 py-1.5 text-xs font-semibold"
                  title="Tất cả phụ đề và tùy chọn giao diện đã được lưu lên server"
                >
                  <CloudCheck className="h-3.5 w-3.5" />
                  Đã lưu
                </span>
              ) : (
                <button
                  type="button"
                  disabled={savingCues}
                  onClick={() => void handleSaveCues()}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                    dirtyCount > 0 || studioDirty
                      ? 'bg-primary-container text-on-primary-container hover:opacity-90'
                      : 'bg-surface-high text-on-surface hover:bg-surface-highest'
                  }`}
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingCues
                    ? 'Đang lưu...'
                    : dirtyCount > 0
                      ? `Lưu (${dirtyCount})`
                      : 'Lưu'}
                </button>
              )}

              <button
                type="button"
                onClick={handleRequestExport}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
              >
                {activeExportJob?.cacheProjectKey === activeProject._id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Xuất ({activeExportJob.progress}%)
                  </>
                ) : (
                  <>
                    <Film className="h-3.5 w-3.5" />
                    Xuất
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={goToHome}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Video mới (ASR)
            </button>
          )}

          {/* Account Avatar Menu */}
          <UserAvatarMenu
            user={currentUser}
            hasByok={hasByok}
            onOpenByok={() => setByokOpen(true)}
            onSignOut={() => handleSignOut()}
            onCacheCleared={() => {
              setVideoFilesByProject({});
              setNotice('Đã gỡ toàn bộ video cache trên trình duyệt.');
            }}
          />
        </nav>
      </header>

      {/* High-contrast live translation progress bar (visible immediately when translating) */}
      {!isHomeView && (isTranslating || startingTranslation) ? (
        <div className="shrink-0 max-w-[1680px] w-full mx-auto px-2.5 pt-1.5">
          <div className="flex items-center gap-3 rounded-xl bg-surface-low border border-primary/35 px-3 py-1.5 shadow-[0_4px_18px_rgba(163,230,53,0.08)]">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary shrink-0">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              Đang dịch AI
            </span>

            <div
              role="progressbar"
              aria-label="Tiến độ dịch phụ đề"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={liveProgress?.percent ?? 0}
              className="relative flex-1 h-2.5 overflow-hidden rounded-full bg-surface-lowest border border-outline-variant/70"
            >
              {liveProgress && liveProgress.percent > 0 ? (
                <div
                  style={{ width: `${Math.min(100, Math.max(6, liveProgress.percent))}%` }}
                  className="h-full rounded-full bg-gradient-to-r from-primary/85 via-primary to-[#D4FF93] transition-[width] duration-300 ease-out"
                />
              ) : (
                <div className="h-full w-[32%] rounded-full bg-gradient-to-r from-primary/60 via-primary to-[#D4FF93] animate-progress-slide" />
              )}
            </div>

            <span className="font-mono text-[11px] text-on-surface tabular-nums shrink-0">
              {liveProgress && liveProgress.totalChunks > 0
                ? `${liveProgress.completedChunks}/${liveProgress.totalChunks} cụm · ${liveProgress.percent}%`
                : 'Đang khởi tạo...'}
            </span>
          </div>
        </div>
      ) : null}

      {/* Floating auto-dismiss toast notifications (top-center) */}
      {(apiError || notice) ? (
        <div
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 max-w-md w-[calc(100vw-2rem)] pointer-events-none"
        >
          {apiError ? (
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-coral/80 bg-[#5B1124]/95 backdrop-blur px-4 py-2 text-xs font-medium text-[#FFE4E6] shadow-[0_8px_30px_rgba(251,113,133,0.28)]">
              <AlertTriangle className="h-4 w-4 text-coral shrink-0" />
              <span className="leading-snug break-words">{apiError}</span>
              <button
                type="button"
                aria-label="Đóng thông báo lỗi"
                onClick={() => setApiError(null)}
                className="rounded-full p-0.5 text-[#FFDADC]/80 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          {notice ? (
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-primary/80 bg-[#274106]/95 backdrop-blur px-4 py-2 text-xs font-medium text-[#EDFFC2] shadow-[0_8px_30px_rgba(163,230,53,0.28)]">
              <Info className="h-4 w-4 text-primary shrink-0" />
              <span className="leading-snug break-words">{notice}</span>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => setNotice(null)}
                className="rounded-full p-0.5 text-[#D4FF93]/80 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Main Content Area: Home vs 3-Column NLE Studio */}
      {isHomeView ? (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 max-w-[1440px] w-full mx-auto items-start">
          {/* Left Rail: Upgraded Project Library */}
          <ProjectLibraryPanel
            projects={projects}
            seriesList={seriesList}
            selectedId={selectedId}
            showVideoHome={showVideoHome}
            loadingList={loadingList}
            userEmail={currentUser.email}
            statusMeta={STATUS_META}
            onRefresh={() => void loadWorkspace()}
            onSelectProject={(projectId) => {
              setShowVideoHome(false);
              setSelectedId(projectId);
            }}
            onOpenExportModal={handleOpenExportFromPill}
            onRenameProject={handleRenameProject}
            onDeleteProject={handleDeleteProject}
            onSignOut={() => handleSignOut()}
          />

          {/* Main ASR Upload Workspace */}
          <main className="lg:col-span-8">
            {loadingProject && !showVideoHome ? (
              <div className="rounded-2xl bg-surface-low border border-outline-variant/60 p-12 flex items-center justify-center gap-2 text-sm text-on-surface-variant">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Đang mở dự án...
              </div>
            ) : (
              <VideoFirstDropzone
                seriesList={seriesList}
                existingProjectIds={projects.map((p) => p._id)}
                processing={asrProcessing}
                progress={asrProgress}
                stage={asrStage}
                error={asrError}
                onStartVideoPipeline={handleStartVideoPipeline}
                onOpenExistingProject={(projectId) => {
                  setShowVideoHome(false);
                  setSelectedId(projectId);
                }}
                onOpenSrtUpload={() => setUploadOpen(true)}
              />
            )}
          </main>
        </div>
      ) : (
        <StudioNleWorkspace
          project={activeProject}
          externalVideoFile={videoFilesByProject[activeProject._id] ?? null}
          geminiApiKey={byokKeys.geminiApiKey}
          isTranslating={isTranslating}
          startingTranslation={startingTranslation}
          savingCues={savingCues}
          resegmentingCues={resegmentingCues}
          extractingGlossary={extractingGlossary}
          savingGlossary={savingGlossary}
          issuesByCueId={issuesByCueId}
          qaCounts={qaCounts}
          burnTriggerSeq={burnTriggerSeq}
          onSelectLocalVideo={(file) => {
            setVideoFilesByProject((prev) => ({
              ...prev,
              [activeProject._id]: file,
            }));
            void saveLocalVideoForProject(activeProject._id, file);
          }}
          onChangePreset={(preset) => void handleChangePreset(preset)}
          onChangeTargetLanguage={(lang) => void handleChangeTargetLanguage(lang)}
          onStartTranslation={() => void handleStartTranslation()}
          onSmartResegment={() => void handleSmartResegmentCues()}
          onAutoSplitLongCues={() => void handleAutoSplitLongCues()}
          onChangeVi={handleChangeVi}
          onToggleCueDisabled={handleToggleCueDisabled}
          onReplaceCues={handleReplaceCues}
          onRestoreCuesFromHistory={handleRestoreCuesFromHistory}
          onRequestRewrite={(cue) => void handleRequestRewrite(cue)}
          onExtractGlossary={handleExtractGlossary}
          onSaveGlossary={handleSaveGlossary}
          onYoutubeMetadataChange={(meta) => {
            setActiveProject((prev) =>
              prev ? { ...prev, youtubeMetadata: meta } : prev,
            );
          }}
          onNotify={(msg) => setNotice(msg)}
        />
      )}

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

      {/* Require Save Before Export Dialog */}
      <Dialog
        open={saveBeforeExportOpen}
        onOpenChange={(next) => {
          if (!savingCues) setSaveBeforeExportOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-md p-5 gap-4">
          <DialogHeader className="pr-6">
            <DialogTitle className="flex items-center gap-2 text-base font-heading">
              <Save className="size-4.5 text-primary shrink-0" />
              Lưu thay đổi trước khi xuất?
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              Bạn đang có{' '}
              {dirtyCount > 0 && studioDirty
                ? `${dirtyCount} dòng phụ đề và cấu hình giao diện / lồng tiếng chưa lưu`
                : dirtyCount > 0
                  ? `${dirtyCount} dòng phụ đề chưa lưu`
                  : 'thay đổi cấu hình giao diện / lồng tiếng chưa lưu'}
              . Hãy lưu dự án trước để bản xuất MP4 luôn khớp chính xác với dữ liệu mới nhất.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={savingCues}
              onClick={() => setSaveBeforeExportOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={savingCues}
              onClick={() => void handleConfirmSaveAndExport()}
            >
              {savingCues ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Đang lưu...
                </>
              ) : (
                <>
                  <Save className="size-3.5" />
                  Lưu &amp; Tiếp tục xuất
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
