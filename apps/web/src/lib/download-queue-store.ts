import { create } from 'zustand';
import { apiClient } from './api-client';
import type { ResolvedSocialVideo, SocialVideoPlatform } from './types';

export type HomeSourceMode = 'local' | 'social';

export const MAX_CONCURRENT_SOCIAL_DOWNLOADS = 2;
export const MAX_CACHED_REUSE_BYTES = 250 * 1024 * 1024; // Keep at most 1 latest file <= 250 MB for 0s reuse
const MAX_STORED_TASKS = 25;
const SOCIAL_PROJECT_LINKS_KEY = 'busub:social-video-projects:v1';
const MAX_STORED_PROJECT_LINKS = 200;

export function makeSocialVideoKey(
  platform: SocialVideoPlatform,
  videoId: string,
): string {
  return `${platform}:${videoId}`;
}

function readPersistedProjectLinks(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SOCIAL_PROJECT_LINKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        result[k] = v;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writePersistedProjectLinks(links: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(links);
    const trimmed =
      entries.length > MAX_STORED_PROJECT_LINKS
        ? Object.fromEntries(entries.slice(-MAX_STORED_PROJECT_LINKS))
        : links;
    window.localStorage.setItem(
      SOCIAL_PROJECT_LINKS_KEY,
      JSON.stringify(trimmed),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export type SocialDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface SocialDownloadTask {
  id: string;
  platform: SocialVideoPlatform;
  videoId: string;
  title: string;
  filename: string;
  coverUrl: string;
  qualityLabel: string;
  downloadUrl: string;
  saveToDisk: boolean;
  openStudio: boolean;
  savedToDisk: boolean;
  status: SocialDownloadStatus;
  progress: number;
  loadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  hasCachedFile?: boolean;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface RequestSocialDownloadInput {
  platform: SocialVideoPlatform;
  videoId: string;
  title: string;
  filename: string;
  coverUrl: string;
  qualityLabel: string;
  downloadUrl: string;
  expectedBytes?: number;
  saveToDisk?: boolean;
  openStudio?: boolean;
}

interface DeferredFile {
  promise: Promise<File>;
  resolve: (file: File) => void;
  reject: (err: unknown) => void;
}

interface DownloadQueueState {
  tasks: SocialDownloadTask[];
  projectLinks: Record<string, string>;
  // Persisted Home downloader UI state so switching Home <-> Studio never resets the tab
  sourceMode: HomeSourceMode;
  socialInput: string;
  resolvedSocial: ResolvedSocialVideo | null;
  selectedQualityId: string;
  setSourceMode: (mode: HomeSourceMode) => void;
  setSocialInput: (input: string) => void;
  setResolvedSocial: (info: ResolvedSocialVideo | null) => void;
  setSelectedQualityId: (qualityId: string) => void;
  /**
   * Single-source-of-truth download entrypoint for BOTH "Tải MP4 về máy" and "Đưa vào Studio".
   * Reuses cached file (0s) or merges intent flags onto any active/queued task with the same URL.
   */
  requestDownload: (input: RequestSocialDownloadInput) => {
    taskId: string;
    promise: Promise<File>;
    reusedCache: boolean;
  };
  cancelOpenStudio: (id: string) => void;
  saveCachedTaskToDisk: (id: string) => boolean;
  cancelTask: (id: string) => void;
  retryTask: (id: string) => void;
  removeTask: (id: string) => void;
  clearFinished: () => void;
  getCachedFile: (downloadUrl: string) => File | null;
  linkProjectToVideo: (
    platform: SocialVideoPlatform,
    videoId: string,
    projectId: string,
  ) => void;
  unlinkProject: (projectId: string) => void;
}

// Keep AbortControllers, deferred Promises, and the single latest reusable File outside reactive state
const activeControllers = new Map<string, AbortController>();
const taskDeferreds = new Map<string, DeferredFile>();
let latestCachedFile: {
  downloadUrl: string;
  taskId?: string;
  file: File;
} | null = null;

function createDeferredFile(): DeferredFile {
  let resolve!: (file: File) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<File>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // Prevent unhandled rejection warnings when nobody is awaiting the task
  promise.catch(() => {});
  return { promise, resolve, reject };
}

function triggerBrowserSave(file: File): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function generateTaskId(): string {
  return `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function trimTasks(tasks: SocialDownloadTask[]): SocialDownloadTask[] {
  if (tasks.length <= MAX_STORED_TASKS) return tasks;
  const active = tasks.filter(
    (t) => t.status === 'downloading' || t.status === 'queued',
  );
  const finished = tasks
    .filter((t) => t.status !== 'downloading' && t.status !== 'queued')
    .slice(0, Math.max(0, MAX_STORED_TASKS - active.length));
  return [...active, ...finished].sort((a, b) => b.createdAt - a.createdAt);
}

export const useDownloadQueueStore = create<DownloadQueueState>((set, get) => {
  const updateTask = (
    id: string,
    updater: (task: SocialDownloadTask) => SocialDownloadTask,
  ) => {
    set((state) => ({
      tasks: state.tasks.map((t) => (t.id === id ? updater(t) : t)),
    }));
  };

  const pumpQueue = () => {
    const state = get();
    let runningCount = state.tasks.filter(
      (t) => t.status === 'downloading',
    ).length;

    if (runningCount >= MAX_CONCURRENT_SOCIAL_DOWNLOADS) return;

    // Pick queued items in FIFO order (oldest createdAt first)
    const queuedTasks = state.tasks
      .filter((t) => t.status === 'queued')
      .sort((a, b) => a.createdAt - b.createdAt);

    for (const nextTask of queuedTasks) {
      if (runningCount >= MAX_CONCURRENT_SOCIAL_DOWNLOADS) break;
      runningCount++;
      void runTask(nextTask.id);
    }
  };

  const runTask = async (taskId: string) => {
    const snapshot = get().tasks.find((t) => t.id === taskId);
    if (!snapshot || snapshot.status !== 'queued') return;

    const controller = new AbortController();
    activeControllers.set(taskId, controller);
    if (!taskDeferreds.has(taskId)) {
      taskDeferreds.set(taskId, createDeferredFile());
    }

    updateTask(taskId, (t) => ({
      ...t,
      status: 'downloading',
      progress: Math.max(2, t.progress),
      loadedBytes: 0,
      speedBytesPerSec: 0,
      error: undefined,
    }));

    try {
      const file = await apiClient.downloadSocialVideoFile({
        downloadUrl: snapshot.downloadUrl,
        filename: snapshot.filename,
        signal: controller.signal,
        onProgress: (percent, loadedBytes, totalBytes, speedBytesPerSec) => {
          updateTask(taskId, (t) => {
            if (t.status !== 'downloading') return t;
            return {
              ...t,
              progress: percent,
              loadedBytes,
              totalBytes: totalBytes > 0 ? totalBytes : t.totalBytes,
              speedBytesPerSec,
            };
          });
        },
      });

      if (controller.signal.aborted) {
        taskDeferreds
          .get(taskId)
          ?.reject(new DOMException('Đã hủy tải video.', 'AbortError'));
        return;
      }

      // Read live intent flags (user may have enabled "saveToDisk" or "openStudio" mid-download!)
      const liveTask = get().tasks.find((t) => t.id === taskId);
      const shouldSaveToDisk = liveTask ? liveTask.saveToDisk : snapshot.saveToDisk;
      if (shouldSaveToDisk) {
        triggerBrowserSave(file);
      }

      const canCache = file.size <= MAX_CACHED_REUSE_BYTES;
      if (canCache) {
        latestCachedFile = {
          downloadUrl: snapshot.downloadUrl,
          taskId,
          file,
        };
      }

      set((state) => ({
        tasks: state.tasks.map((t) => {
          if (t.id === taskId) {
            return {
              ...t,
              filename: file.name,
              status: 'completed',
              progress: 100,
              loadedBytes: file.size,
              totalBytes: file.size,
              speedBytesPerSec: 0,
              openStudio: false,
              savedToDisk: shouldSaveToDisk || t.savedToDisk,
              hasCachedFile: canCache,
              completedAt: Date.now(),
            };
          }
          // Replace previous cached flag when a new <= 250 MB file takes the single RAM slot
          return canCache && t.hasCachedFile
            ? { ...t, hasCachedFile: false }
            : t;
        }),
      }));

      taskDeferreds.get(taskId)?.resolve(file);
    } catch (err: unknown) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        updateTask(taskId, (t) =>
          t.status === 'cancelled'
            ? t
            : {
                ...t,
                status: 'cancelled',
                openStudio: false,
                speedBytesPerSec: 0,
              },
        );
        taskDeferreds
          .get(taskId)
          ?.reject(new DOMException('Đã hủy tải video.', 'AbortError'));
      } else {
        const message =
          err instanceof Error ? err.message : 'Lỗi tải video xuống máy.';
        updateTask(taskId, (t) => ({
          ...t,
          status: 'error',
          openStudio: false,
          speedBytesPerSec: 0,
          error: message,
        }));
        taskDeferreds.get(taskId)?.reject(new Error(message));
      }
    } finally {
      activeControllers.delete(taskId);
      taskDeferreds.delete(taskId);
      pumpQueue();
    }
  };

  return {
    tasks: [],
    projectLinks: readPersistedProjectLinks(),
    sourceMode: 'local',
    socialInput: '',
    resolvedSocial: null,
    selectedQualityId: '',

    setSourceMode: (mode) => set({ sourceMode: mode }),
    setSocialInput: (input) => set({ socialInput: input }),
    setResolvedSocial: (info) => set({ resolvedSocial: info }),
    setSelectedQualityId: (qualityId) => set({ selectedQualityId: qualityId }),

    requestDownload: (input) => {
      const wantSave = Boolean(input.saveToDisk);
      const wantStudio = Boolean(input.openStudio);

      // 1. Instant 0s reuse if exact downloadUrl is already in our single RAM cache
      if (
        latestCachedFile &&
        latestCachedFile.downloadUrl === input.downloadUrl
      ) {
        const cachedFile = latestCachedFile.file;
        if (wantSave) {
          triggerBrowserSave(cachedFile);
        }
        const existingCompleted = get().tasks.find(
          (t) =>
            t.downloadUrl === input.downloadUrl && t.status === 'completed',
        );
        if (existingCompleted) {
          if (wantSave && !existingCompleted.savedToDisk) {
            updateTask(existingCompleted.id, (t) => ({
              ...t,
              saveToDisk: true,
              savedToDisk: true,
            }));
          }
          return {
            taskId: existingCompleted.id,
            promise: Promise.resolve(cachedFile),
            reusedCache: true,
          };
        }
        return {
          taskId: latestCachedFile.taskId ?? generateTaskId(),
          promise: Promise.resolve(cachedFile),
          reusedCache: true,
        };
      }

      // 2. If an active or queued download for the exact same URL already exists, MERGE intents!
      const existingActive = get().tasks.find(
        (t) =>
          t.downloadUrl === input.downloadUrl &&
          (t.status === 'downloading' || t.status === 'queued'),
      );
      if (existingActive) {
        updateTask(existingActive.id, (t) => ({
          ...t,
          saveToDisk: t.saveToDisk || wantSave,
          openStudio: t.openStudio || wantStudio,
        }));
        let def = taskDeferreds.get(existingActive.id);
        if (!def) {
          def = createDeferredFile();
          taskDeferreds.set(existingActive.id, def);
        }
        return {
          taskId: existingActive.id,
          promise: def.promise,
          reusedCache: false,
        };
      }

      // 3. Create one new unified task in Danh sách tải
      const id = generateTaskId();
      const def = createDeferredFile();
      taskDeferreds.set(id, def);

      const newTask: SocialDownloadTask = {
        id,
        platform: input.platform,
        videoId: input.videoId,
        title: input.title,
        filename: input.filename,
        coverUrl: input.coverUrl,
        qualityLabel: input.qualityLabel,
        downloadUrl: input.downloadUrl,
        saveToDisk: wantSave,
        openStudio: wantStudio,
        savedToDisk: false,
        status: 'queued',
        progress: 0,
        loadedBytes: 0,
        totalBytes: input.expectedBytes ?? 0,
        speedBytesPerSec: 0,
        hasCachedFile: false,
        createdAt: Date.now(),
      };

      set((state) => ({
        tasks: trimTasks([newTask, ...state.tasks]),
      }));
      pumpQueue();
      return { taskId: id, promise: def.promise, reusedCache: false };
    },

    cancelOpenStudio: (id) => {
      const target = get().tasks.find((t) => t.id === id);
      if (!target) return;
      if (target.saveToDisk) {
        // User also wants the file on disk — only turn off auto-open Studio!
        updateTask(id, (t) => ({ ...t, openStudio: false }));
      } else {
        // Download was ONLY for opening Studio — cancel the whole task
        get().cancelTask(id);
      }
    },

    saveCachedTaskToDisk: (id) => {
      const target = get().tasks.find((t) => t.id === id);
      if (
        !target ||
        !latestCachedFile ||
        latestCachedFile.downloadUrl !== target.downloadUrl
      ) {
        return false;
      }
      triggerBrowserSave(latestCachedFile.file);
      updateTask(id, (t) => ({ ...t, saveToDisk: true, savedToDisk: true }));
      return true;
    },

    cancelTask: (id) => {
      const ctrl = activeControllers.get(id);
      if (ctrl) {
        ctrl.abort();
        activeControllers.delete(id);
      }
      const def = taskDeferreds.get(id);
      if (def) {
        def.reject(new DOMException('Đã hủy tải video.', 'AbortError'));
        taskDeferreds.delete(id);
      }
      updateTask(id, (t) => ({
        ...t,
        status: 'cancelled',
        openStudio: false,
        speedBytesPerSec: 0,
      }));
      pumpQueue();
    },

    retryTask: (id) => {
      const existing = get().tasks.find((t) => t.id === id);
      if (
        !existing ||
        existing.status === 'downloading' ||
        existing.status === 'queued'
      ) {
        return;
      }
      taskDeferreds.set(id, createDeferredFile());
      updateTask(id, (t) => ({
        ...t,
        status: 'queued',
        saveToDisk: t.saveToDisk || !t.openStudio,
        progress: 0,
        loadedBytes: 0,
        speedBytesPerSec: 0,
        hasCachedFile: false,
        error: undefined,
        createdAt: Date.now(),
      }));
      pumpQueue();
    },

    removeTask: (id) => {
      const ctrl = activeControllers.get(id);
      if (ctrl) {
        ctrl.abort();
        activeControllers.delete(id);
      }
      const def = taskDeferreds.get(id);
      if (def) {
        def.reject(new DOMException('Đã xóa tác vụ tải.', 'AbortError'));
        taskDeferreds.delete(id);
      }
      if (latestCachedFile?.taskId === id) {
        latestCachedFile = null;
      }
      set((state) => ({
        tasks: state.tasks.filter((t) => t.id !== id),
      }));
      pumpQueue();
    },

    clearFinished: () => {
      if (latestCachedFile) {
        const owner = get().tasks.find((t) => t.id === latestCachedFile?.taskId);
        if (
          !owner ||
          (owner.status !== 'downloading' && owner.status !== 'queued')
        ) {
          latestCachedFile = null;
        }
      }
      set((state) => ({
        tasks: state.tasks.filter(
          (t) => t.status === 'downloading' || t.status === 'queued',
        ),
      }));
    },

    getCachedFile: (downloadUrl) => {
      if (latestCachedFile && latestCachedFile.downloadUrl === downloadUrl) {
        return latestCachedFile.file;
      }
      return null;
    },

    linkProjectToVideo: (platform, videoId, projectId) => {
      if (!videoId || !projectId) return;
      const key = makeSocialVideoKey(platform, videoId);
      set((state) => {
        const nextLinks = { ...state.projectLinks, [key]: projectId };
        writePersistedProjectLinks(nextLinks);
        return { projectLinks: nextLinks };
      });
    },

    unlinkProject: (projectId) => {
      if (!projectId) return;
      set((state) => {
        let changed = false;
        const nextLinks: Record<string, string> = {};
        for (const [k, v] of Object.entries(state.projectLinks)) {
          if (v === projectId) {
            changed = true;
          } else {
            nextLinks[k] = v;
          }
        }
        if (!changed) return state;
        writePersistedProjectLinks(nextLinks);
        return { projectLinks: nextLinks };
      });
    },
  };
});
