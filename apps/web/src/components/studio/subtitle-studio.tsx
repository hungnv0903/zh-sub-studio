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
  ChevronLeft,
  CloudCheck,
  Film,
  FolderOpen,
  Info,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Menu,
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
import {
  extractAudioSlicesFromAudio,
  extractCompressedAudio,
} from '@/lib/audio-extractor';
import { detectSpeechGapsFromAudioFile } from '@/lib/audio-gap-detector';
import { transcribeVideoWithTinyAsr } from '@/lib/tinyasr-client';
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
  type AsrEngineMode,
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileProjectsOpen, setMobileProjectsOpen] = useState(false);

  // Editing & dirty state tracking
  const dirtyCueIdsRef = useRef<Set<number>>(new Set());
  const fullReplaceDirtyRef = useRef(false);
  const activeCuesRef = useRef<SubtitleCue[]>([]);
  const activeProjectIdRef = useRef<string | null>(null);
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
    asrEngine?: AsrEngineMode;
    seriesId?: string;
    autoTranslate: boolean;
  }): Promise<string | undefined> => {
    const effectiveEngine: AsrEngineMode = params.asrEngine ?? 'tinyasr';
    const engineLabel =
      effectiveEngine === 'gemini'
        ? 'Gemini Audio (gemini-transcribe-1)'
        : effectiveEngine === 'fast'
          ? 'Groq Whisper Turbo'
          : effectiveEngine === 'tinyasr'
            ? 'TinyASR WASM (Cục bộ)'
            : 'Groq Whisper Large v3';

    setAsrProcessing(true);
    setAsrError(null);
    setAsrProgress(5);
    setAsrStage(
      effectiveEngine === 'tinyasr'
        ? 'Chuẩn bị nhận diện cục bộ bằng TinyASR WASM...'
        : 'Chuẩn bị tách âm thanh từ video cục bộ...',
    );
    try {
      let created: ProjectDetail;
      let rescuedCuesCount = 0;
      let rescuedGapsCount = 0;
      let localAsrSuffix = '';

      if (effectiveEngine === 'tinyasr') {
        // Option 4: 100% client-side TinyASR (Telegram) — 0 audio bytes uploaded, 0 Groq/Gemini ASR quota spent
        const tinyResult = await transcribeVideoWithTinyAsr({
          videoFile: params.videoFile,
          sourceLanguage: params.sourceLanguage,
          onProgress: (pct, stage) => {
            setAsrProgress(pct);
            setAsrStage(stage);
          },
        });

        setAsrProgress(90);
        setAsrStage('Đang chuẩn hóa mốc thời gian & lưu dự án...');
        created = await apiClient.createFromTranscript(
          {
            title: params.title,
            originalFilename: params.videoFile.name,
            preset: params.preset,
            sourceLanguage: params.sourceLanguage,
            targetLanguage: params.targetLanguage,
            detectedLanguage: tinyResult.detectedLanguage,
            seriesId: params.seriesId,
            runResegment: false,
            words: tinyResult.words,
          },
          byokKeys.geminiApiKey,
        );
        const speedTag =
          tinyResult.rtf > 0 ? ` · ${(1 / tinyResult.rtf).toFixed(0)}× realtime` : '';
        localAsrSuffix = ` · TinyASR cục bộ${speedTag}`;
      } else {
        const audioFile = await extractCompressedAudio({
          videoFile: params.videoFile,
          onProgress: (pct, stage) => {
            setAsrProgress(Math.round(pct * 0.55));
            setAsrStage(stage);
          },
        });

        setAsrProgress(62);
        setAsrStage(`Đang gửi âm thanh nhận diện giọng nói (${engineLabel})...`);
        const stageStartMs = Date.now();
        const progressTimer = window.setInterval(() => {
          const elapsedSec = (Date.now() - stageStartMs) / 1000;
          if (elapsedSec < 4) {
            setAsrProgress(66);
            setAsrStage(`Đang nhận diện giọng nói (${engineLabel})...`);
          } else if (elapsedSec < 9) {
            setAsrProgress(72);
            setAsrStage('Đang ngắt câu & thêm dấu câu thông minh bằng AI...');
          } else {
            setAsrProgress((prev) => (prev < 78 ? prev + 1 : 78));
            setAsrStage('Đang hoàn thiện mốc thời gian phụ đề...');
          }
        }, 1500);

        try {
          created = await apiClient.uploadFromAudio(
            {
              audioFile,
              title: params.title,
              preset: params.preset,
              sourceLanguage: params.sourceLanguage,
              targetLanguage: params.targetLanguage,
              asrEngine: effectiveEngine,
              seriesId: params.seriesId,
            },
            byokKeys.groqApiKey,
            byokKeys.geminiApiKey,
          );
        } finally {
          window.clearInterval(progressTimer);
        }

        // Smart Multi-Gap Energy Rescue (Method A):
        // Analyze the already-extracted MP3 client-side (<200ms) to detect EVERY uncovered
        // gap >= 4s (intro, mid-video, outro) with audible speech energy, then rescue with Gemini Audio.
        if (effectiveEngine !== 'gemini' && created.cues.length > 0) {
          setAsrProgress(80);
          setAsrStage('Đang quét sóng âm tìm câu thoại bị sót giữa video...');
          try {
            const speechGaps = await detectSpeechGapsFromAudioFile(
              audioFile,
              created.cues,
              {
                minGapMs: 4_000,
                maxGaps: 5,
                maxSliceMs: 45_000,
              },
            );

            if (speechGaps.length > 0) {
              setAsrProgress(82);
              setAsrStage(
                `Phát hiện ${speechGaps.length} đoạn có giọng nói nghi bị sót — đang cắt âm thanh...`,
              );
              const slicedFiles = await extractAudioSlicesFromAudio({
                audioFile,
                slices: speechGaps.map((g) => ({
                  startSec: g.startMs / 1000,
                  endSec: g.endMs / 1000,
                })),
                vocalBoost: false,
              });

              for (let i = 0; i < speechGaps.length; i++) {
                const gap = speechGaps[i]!;
                const sliceFile = slicedFiles[i];
                if (!sliceFile) continue;

                const mm = Math.floor(gap.startMs / 60_000);
                const ss = Math.floor((gap.startMs % 60_000) / 1000);
                const startLabel = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
                setAsrProgress(
                  83 + Math.round(((i + 0.5) / speechGaps.length) * 8),
                );
                setAsrStage(
                  `Đang quét bù Gemini Audio đoạn ${i + 1}/${speechGaps.length} (từ ${startLabel})...`,
                );

                try {
                  const rescued = await apiClient.rescueAudioRange(
                    created._id,
                    {
                      audioFile: sliceFile,
                      startOffsetMs: gap.startMs,
                      endOffsetMs: gap.endMs,
                      engine: 'gemini',
                      mode: 'merge',
                      sourceLanguage: params.sourceLanguage,
                    },
                    byokKeys.groqApiKey,
                    byokKeys.geminiApiKey,
                  );
                  if (rescued.addedCount > 0) {
                    created = rescued.project;
                    rescuedCuesCount += rescued.addedCount;
                    rescuedGapsCount += 1;
                  }
                } catch (gapErr: unknown) {
                  const msg =
                    gapErr instanceof Error ? gapErr.message : String(gapErr);
                  // Stop rescuing remaining gaps cleanly if Gemini hits quota/auth limit
                  if (/\b(429|401|403|quota|rate limit|api key)\b/i.test(msg)) {
                    break;
                  }
                }
              }
            }
          } catch {
            // Non-fatal: retain primary ASR cues cleanly
          }
        }
      }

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

      const rescueSuffix =
        rescuedCuesCount > 0
          ? ` · tự quét bù +${rescuedCuesCount} câu từ ${rescuedGapsCount} đoạn bị sót`
          : localAsrSuffix;

      if (params.targetLanguage === 'none') {
        setNotice(
          `Đã tạo phụ đề gốc thông minh (${created.cues.length} dòng${rescueSuffix} · ${formatProjectLanguageBadge(created.sourceLanguage, created.targetLanguage)}). Sẵn sàng chỉnh sửa & xuất MP4!`,
        );
      } else if (params.autoTranslate) {
        setAsrProgress(92);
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
            `Đã tạo sub gốc (${created.cues.length} dòng${rescueSuffix}) và xếp hàng dịch tự động.`,
          );
        } catch (transErr: unknown) {
          setNotice(
            `Đã tạo sub gốc (${created.cues.length} dòng${rescueSuffix}). Chưa tự dịch được: ${transErr instanceof Error ? transErr.message : 'thiếu Gemini key'}`,
          );
        }
      } else {
        setNotice(
          `Đã tách sub gốc (${created.cues.length} dòng${rescueSuffix}). Hãy duyệt Từ điển trước khi bấm Dịch AI.`,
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
    const nextProjects = projects.filter((p) => p._id !== id);
    setProjects(nextProjects);
    if (selectedId === id) {
      const fallbackId = nextProjects[0]?._id ?? null;
      setSelectedId(fallbackId);
      writeActiveProjectId(fallbackId);
      if (!fallbackId) {
        setActiveProject(null);
      }
    }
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
    activeProjectIdRef.current = activeProject?._id ?? null;
  }, [activeProject]);

  const handleChangeVi = useCallback((cueId: number, value: string) => {
    const projectId = activeProjectIdRef.current;
    const beforeCues = activeCuesRef.current;
    if (!projectId || beforeCues.length === 0) return;

    const nextCues = beforeCues.map((cue) =>
      cue.id === cueId ? { ...cue, vi: value } : cue,
    );
    activeCuesRef.current = nextCues;
    dirtyCueIdsRef.current.add(cueId);

    useStudioHistoryStore.getState().recordCuesChange({
      before: beforeCues,
      after: nextCues,
      label: `Sửa phụ đề #${cueId}`,
      mergeKey: `cue-text-${cueId}`,
    });
    writeCuesDraft(projectId, {
      cues: nextCues,
      dirtyIds: Array.from(dirtyCueIdsRef.current),
      fullReplace: fullReplaceDirtyRef.current,
    });

    setDirtyCount(dirtyCueIdsRef.current.size);
    setHasSavedCurrent(false);
    setActiveProject((prev) => (prev ? { ...prev, cues: nextCues } : prev));
  }, []);

  const handleReplaceCues = useCallback(
    (
      nextCues: SubtitleCue[],
      changedCueIds?: number[],
      forceFullReplace: boolean = false,
      historyLabel?: string,
    ) => {
      const projectId = activeProjectIdRef.current;
      const beforeCues = activeCuesRef.current;
      if (!projectId) return;

      const ids = changedCueIds ?? nextCues.map((c) => c.id);
      for (const id of ids) {
        dirtyCueIdsRef.current.add(id);
      }
      if (forceFullReplace || beforeCues.length !== nextCues.length) {
        fullReplaceDirtyRef.current = true;
      }
      activeCuesRef.current = nextCues;

      useStudioHistoryStore.getState().recordCuesChange({
        before: beforeCues,
        after: nextCues,
        label: historyLabel ?? 'Chỉnh phụ đề / Timeline',
      });
      writeCuesDraft(projectId, {
        cues: nextCues,
        dirtyIds: Array.from(dirtyCueIdsRef.current),
        fullReplace: fullReplaceDirtyRef.current,
      });

      setDirtyCount(dirtyCueIdsRef.current.size);
      setHasSavedCurrent(false);
      setActiveProject((prev) => (prev ? { ...prev, cues: nextCues } : prev));
    },
    [],
  );

  const handleRestoreCuesFromHistory = useCallback((restoredCues: SubtitleCue[]) => {
    const projectId = activeProjectIdRef.current;
    const prevCues = activeCuesRef.current;
    if (!projectId) return;

    const prevById = new Map(prevCues.map((c) => [c.id, c]));
    const lengthOrIdsChanged =
      prevCues.length !== restoredCues.length ||
      restoredCues.some((c, idx) => prevCues[idx]?.id !== c.id);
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

    activeCuesRef.current = restoredCues;
    writeCuesDraft(projectId, {
      cues: restoredCues,
      dirtyIds: Array.from(dirtyCueIdsRef.current),
      fullReplace: fullReplaceDirtyRef.current,
    });

    setDirtyCount(dirtyCueIdsRef.current.size);
    setHasSavedCurrent(false);
    setActiveProject((prev) => (prev ? { ...prev, cues: restoredCues } : prev));
  }, []);

  const handleToggleCueDisabled = useCallback((cueId: number) => {
    const projectId = activeProjectIdRef.current;
    const beforeCues = activeCuesRef.current;
    if (!projectId || beforeCues.length === 0) return;

    const target = beforeCues.find((c) => c.id === cueId);
    const nextDisabled = !target?.disabled;
    const nextCues = beforeCues.map((cue) =>
      cue.id === cueId ? { ...cue, disabled: nextDisabled } : cue,
    );
    activeCuesRef.current = nextCues;
    dirtyCueIdsRef.current.add(cueId);

    useStudioHistoryStore.getState().recordCuesChange({
      before: beforeCues,
      after: nextCues,
      label: nextDisabled ? `Bỏ qua phụ đề #${cueId}` : `Bật lại phụ đề #${cueId}`,
    });
    writeCuesDraft(projectId, {
      cues: nextCues,
      dirtyIds: Array.from(dirtyCueIdsRef.current),
      fullReplace: fullReplaceDirtyRef.current,
    });

    setDirtyCount(dirtyCueIdsRef.current.size);
    setHasSavedCurrent(false);
    setActiveProject((prev) => (prev ? { ...prev, cues: nextCues } : prev));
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
          const sanitizedFullCues = activeProject.cues.map((cue) => ({
            id: cue.id,
            startTime: cue.startTime,
            endTime: cue.endTime,
            startMs: cue.startMs,
            endMs: cue.endMs,
            zh: cue.zh ?? '',
            vi: cue.vi ?? '',
            disabled: Boolean(cue.disabled),
          }));
          updated = await apiClient.replaceCues(
            activeProject._id,
            sanitizedFullCues,
          );
          savedCueCount = sanitizedFullCues.length;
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
          ? 'min-h-[100dvh] flex flex-col bg-surface text-on-surface'
          : 'h-[100dvh] overflow-hidden flex flex-col bg-surface text-on-surface'
      }
    >
      {/* Top BuSub Studio Header */}
      <header
        className={`shrink-0 sticky top-0 z-30 bg-surface-low border-b border-outline-variant/60 flex items-center justify-between gap-2 ${
          isHomeView ? 'px-3 sm:px-4 lg:px-5 py-2 sm:py-2.5' : 'px-2.5 sm:px-3 py-1.5'
        }`}
      >
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          {!isHomeView ? (
            <button
              type="button"
              onClick={goToHome}
              aria-label="Về trang chủ"
              className="lg:hidden h-8 w-8 rounded-full bg-surface-high text-on-surface inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={goToHome}
            className="text-left cursor-pointer min-w-0"
            title="Về trang chủ BuSub"
          >
            <BuSubLogo
              size={isHomeView ? 'md' : 'sm'}
              subtitle={
                isHomeView
                  ? hasByok
                    ? 'BYOK: Đã gắn'
                    : 'Dịch phụ đề AI cho Creator'
                  : activeProject?.title ?? 'Studio Pro'
              }
            />
          </button>
        </div>

        {/* Mobile Compact Header Actions (< lg) */}
        <div className="flex lg:hidden items-center gap-1.5 shrink-0">
          {isHomeView ? (
            <button
              type="button"
              onClick={() => setMobileProjectsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface-high px-3 py-1.5 text-xs font-semibold text-on-surface active:scale-95 transition-transform cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-primary" />
              <span>Dự án ({projects.length})</span>
              {activeExportJob || hasActiveDubbing ? (
                <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
              ) : null}
            </button>
          ) : activeProject ? (
            <>
              {dirtyCount === 0 && !studioDirty && hasSavedCurrent ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-high text-success px-2.5 py-1.5 text-[11px] font-semibold">
                  <CloudCheck className="h-3.5 w-3.5" />
                  <span className="hidden xs:inline">Đã lưu</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={savingCues}
                  onClick={() => void handleSaveCues()}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-50 cursor-pointer ${
                    dirtyCount > 0 || studioDirty
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-high text-on-surface'
                  }`}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{dirtyCount > 0 ? `Lưu (${dirtyCount})` : 'Lưu'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRequestExport}
                className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-[11px] font-semibold text-primary-foreground cursor-pointer"
              >
                {activeExportJob?.cacheProjectKey === activeProject._id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{activeExportJob.progress}%</span>
                  </>
                ) : (
                  <>
                    <Film className="h-3.5 w-3.5" />
                    <span>Xuất</span>
                  </>
                )}
              </button>
            </>
          ) : null}

          <button
            type="button"
            aria-label="Mở menu công cụ"
            onClick={() => setMobileMenuOpen(true)}
            className="h-8 w-8 rounded-full bg-surface-high text-on-surface inline-flex items-center justify-center cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        {/* Desktop Full Navigation Bar (>= lg, 100% preserved) */}
        <nav
          aria-label="Thanh công cụ chính"
          className="hidden lg:flex flex-wrap items-center gap-2"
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

      {/* Persistent error banner when the current project's last AI translation failed */}
      {!isHomeView &&
      !isTranslating &&
      !startingTranslation &&
      activeProject?.status === 'failed' &&
      activeProject.errorMessage ? (
        <div className="shrink-0 max-w-[1680px] w-full mx-auto px-2.5 pt-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral/50 bg-coral-container/40 px-3 py-1.5 text-xs text-on-coral-container">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <AlertTriangle className="h-3.5 w-3.5 text-coral shrink-0" />
              <span className="truncate" title={activeProject.errorMessage}>
                <strong>Lỗi dịch AI:</strong> {activeProject.errorMessage}
              </span>
            </div>
            {(activeProject.targetLanguage ?? 'vi') !== 'none' ? (
              <button
                type="button"
                onClick={() => void handleStartTranslation()}
                className="shrink-0 rounded-full bg-coral px-3 py-1 text-[11px] font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
              >
                Thử dịch lại
              </button>
            ) : null}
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
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 p-3 sm:p-4 max-w-[1440px] w-full mx-auto items-start pb-safe">
          {/* Desktop Left Rail: Project Library (hidden on mobile; accessed via "Dự án" drawer) */}
          <ProjectLibraryPanel
            className="hidden lg:flex lg:col-span-4 rounded-2xl bg-surface-low border border-outline-variant/60 p-3.5 flex-col gap-3 lg:min-h-[600px] lg:max-h-[calc(100vh-5.5rem)]"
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
          groqApiKey={byokKeys.groqApiKey}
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

      {/* Mobile Slide-Over Projects Drawer (< lg) */}
      {mobileProjectsOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Thư viện dự án"
        >
          <button
            type="button"
            aria-label="Đóng nền"
            onClick={() => setMobileProjectsOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
          />
          <div className="relative z-10 w-[90vw] max-w-[380px] h-[100dvh] bg-surface-low border-r border-outline-variant shadow-2xl flex flex-col">
            <ProjectLibraryPanel
              className="flex-1 min-h-0 p-3.5 pb-safe flex flex-col gap-3"
              projects={projects}
              seriesList={seriesList}
              selectedId={selectedId}
              showVideoHome={showVideoHome}
              loadingList={loadingList}
              userEmail={currentUser.email}
              statusMeta={STATUS_META}
              onRefresh={() => void loadWorkspace()}
              onSelectProject={(projectId) => {
                setMobileProjectsOpen(false);
                setShowVideoHome(false);
                setSelectedId(projectId);
              }}
              onOpenExportModal={(projectId) => {
                setMobileProjectsOpen(false);
                handleOpenExportFromPill(projectId);
              }}
              onRenameProject={handleRenameProject}
              onDeleteProject={handleDeleteProject}
              onSignOut={() => {
                setMobileProjectsOpen(false);
                handleSignOut();
              }}
              onCloseDrawer={() => setMobileProjectsOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {/* Mobile Action Menu Bottom Sheet (< lg) */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label="Menu BuSub"
        >
          <button
            type="button"
            aria-label="Đóng menu"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
          />
          <div className="relative z-10 w-full rounded-t-2xl bg-surface-low border-t border-outline-variant p-4 pb-safe space-y-3 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-outline-variant/60">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-on-surface truncate">
                  {currentUser.email}
                </p>
                <p className="text-[11px] text-on-surface-variant">
                  {hasByok ? 'BYOK Key đã gắn (không tốn hạn mức)' : 'Tài khoản BuSub'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setMobileMenuOpen(false)}
                className="h-8 w-8 rounded-full bg-surface-high text-on-surface inline-flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setMobileProjectsOpen(true);
                }}
                className="flex items-center gap-2 rounded-xl bg-surface-container px-3 py-3 text-xs font-semibold text-on-surface active:bg-surface-high cursor-pointer"
              >
                <FolderOpen className="h-4 w-4 text-primary shrink-0" />
                <span>Dự án ({projects.length})</span>
              </button>

              {!isHomeView ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    goToHome();
                  }}
                  className="flex items-center gap-2 rounded-xl bg-surface-container px-3 py-3 text-xs font-semibold text-on-surface active:bg-surface-high cursor-pointer"
                >
                  <PlusCircle className="h-4 w-4 text-primary shrink-0" />
                  <span>Video mới</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setUploadOpen(true);
                  }}
                  className="flex items-center gap-2 rounded-xl bg-surface-container px-3 py-3 text-xs font-semibold text-on-surface active:bg-surface-high cursor-pointer"
                >
                  <UploadCloud className="h-4 w-4 text-primary shrink-0" />
                  <span>Tải .srt / .ass</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSeriesOpen(true);
                }}
                className="flex items-center gap-2 rounded-xl bg-surface-container px-3 py-3 text-xs font-semibold text-on-surface active:bg-surface-high cursor-pointer"
              >
                <FolderOpen className="h-4 w-4 text-sky-accent shrink-0" />
                <span>Bộ phim ({seriesList.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setBatchOpen(true);
                }}
                className="flex items-center gap-2 rounded-xl bg-surface-container px-3 py-3 text-xs font-semibold text-on-surface active:bg-surface-high cursor-pointer"
              >
                <Layers className="h-4 w-4 text-sky-accent shrink-0" />
                <span>Dịch hàng loạt</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setByokOpen(true);
                }}
                className="col-span-2 flex items-center justify-between rounded-xl bg-surface-container px-3 py-3 text-xs font-semibold text-on-surface active:bg-surface-high cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className={`h-4 w-4 shrink-0 ${hasByok ? 'text-primary' : 'text-on-surface-variant'}`} />
                  <span>API Key cá nhân (BYOK)</span>
                </span>
                <span className={`text-[11px] font-mono ${hasByok ? 'text-success' : 'text-on-surface-variant'}`}>
                  {hasByok ? 'Đã gắn' : 'Chưa gắn'}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleSignOut();
              }}
              className="w-full flex items-center justify-center gap-2 rounded-full border border-coral/40 bg-coral-container/30 py-2.5 text-xs font-semibold text-coral active:opacity-80 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      ) : null}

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
