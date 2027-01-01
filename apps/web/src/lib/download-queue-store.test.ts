import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './api-client';
import {
  SOCIAL_DOWNLOAD_TASKS_KEY,
  deserializeTasksFromStorage,
  useDownloadQueueStore,
  type SocialDownloadTask,
} from './download-queue-store';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('download-queue-store persistence (Level 1)', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('window', {
      localStorage: storage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
    });
    useDownloadQueueStore.setState({
      tasks: [],
      projectLinks: {},
      sourceMode: 'local',
      socialInput: '',
      resolvedSocial: null,
      selectedQualityId: '',
      hydrated: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('normalizes interrupted downloading/queued tasks on reload and clears RAM cache flags', () => {
    const stored: SocialDownloadTask[] = [
      {
        id: 'dl_active',
        platform: 'douyin',
        videoId: '111',
        title: 'Active Video',
        filename: 'BuSub_active.mp4',
        coverUrl: 'https://example.com/a.jpg',
        qualityId: '1080p',
        qualityLabel: '1080p Full HD',
        downloadUrl: 'https://cdn.example.com/old.mp4',
        sourceUrl: 'https://v.douyin.com/abc123/',
        saveToDisk: true,
        openStudio: true,
        savedToDisk: false,
        status: 'downloading',
        progress: 48,
        loadedBytes: 10_000,
        totalBytes: 20_000,
        speedBytesPerSec: 500_000,
        hasCachedFile: false,
        createdAt: 1000,
      },
      {
        id: 'dl_done',
        platform: 'tiktok',
        videoId: '222',
        title: 'Done Video',
        filename: 'BuSub_done.mp4',
        coverUrl: 'https://example.com/b.jpg',
        qualityId: 'hd',
        qualityLabel: 'HD',
        downloadUrl: 'https://cdn.example.com/done.mp4',
        sourceUrl: 'https://vt.tiktok.com/xyz/',
        saveToDisk: true,
        openStudio: false,
        savedToDisk: true,
        status: 'completed',
        progress: 100,
        loadedBytes: 5_000_000,
        totalBytes: 5_000_000,
        speedBytesPerSec: 0,
        hasCachedFile: true,
        createdAt: 2000,
        completedAt: 2500,
      },
    ];

    const restored = deserializeTasksFromStorage(JSON.stringify(stored));
    expect(restored).toHaveLength(2);

    const activeRestored = restored.find((t) => t.id === 'dl_active')!;
    expect(activeRestored.status).toBe('cancelled');
    expect(activeRestored.openStudio).toBe(false);
    expect(activeRestored.speedBytesPerSec).toBe(0);
    expect(activeRestored.hasCachedFile).toBe(false);
    expect(activeRestored.error).toMatch(/tải lại trang/i);

    const doneRestored = restored.find((t) => t.id === 'dl_done')!;
    expect(doneRestored.status).toBe('completed');
    expect(doneRestored.savedToDisk).toBe(true);
    expect(doneRestored.hasCachedFile).toBe(false);
    expect(doneRestored.sourceUrl).toBe('https://vt.tiktok.com/xyz/');
  });

  it('persists completed tasks to localStorage without writing during intermediate progress ticks', async () => {
    const setItemSpy = vi.spyOn(storage, 'setItem');
    vi.spyOn(apiClient, 'downloadSocialVideoFile').mockImplementation(
      async ({ filename, onProgress }) => {
        onProgress?.(20, 200, 1000, 100);
        onProgress?.(50, 500, 1000, 100);
        onProgress?.(85, 850, 1000, 100);
        return new File(['mp4-bytes'], filename, { type: 'video/mp4' });
      },
    );

    const { promise } = useDownloadQueueStore.getState().requestDownload({
      platform: 'douyin',
      videoId: '999',
      title: 'Test Douyin',
      filename: 'BuSub_test.mp4',
      coverUrl: 'https://example.com/c.jpg',
      qualityId: '1080p',
      qualityLabel: '1080p Full HD',
      downloadUrl: 'https://cdn.example.com/video.mp4',
      sourceUrl: 'https://v.douyin.com/test999/',
      saveToDisk: false,
      openStudio: false,
    });

    await promise;

    // Must write ONLY on create + completion (2 writes), never on the 3 progress ticks
    const taskWrites = setItemSpy.mock.calls.filter(
      ([key]) => key === SOCIAL_DOWNLOAD_TASKS_KEY,
    );
    expect(taskWrites.length).toBeLessThanOrEqual(2);

    const raw = storage.getItem(SOCIAL_DOWNLOAD_TASKS_KEY);
    expect(raw).not.toBeNull();
    const persisted = deserializeTasksFromStorage(raw);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      videoId: '999',
      status: 'completed',
      sourceUrl: 'https://v.douyin.com/test999/',
      qualityId: '1080p',
    });
  });

  it('automatically re-resolves an expired CDN downloadUrl via sourceUrl on retry/redownload', async () => {
    const expiredTask: SocialDownloadTask = {
      id: 'dl_expired',
      platform: 'douyin',
      videoId: '555',
      title: 'Expired Link Video',
      filename: 'BuSub_expired.mp4',
      coverUrl: 'https://example.com/old-cover.jpg',
      qualityId: '1080p',
      qualityLabel: '1080p Full HD',
      downloadUrl: 'https://cdn.example.com/expired-token.mp4',
      sourceUrl: 'https://v.douyin.com/fresh555/',
      saveToDisk: true,
      openStudio: false,
      savedToDisk: true,
      status: 'completed',
      progress: 100,
      loadedBytes: 1234,
      totalBytes: 1234,
      speedBytesPerSec: 0,
      hasCachedFile: false,
      createdAt: 1000,
      completedAt: 1200,
    };

    storage.setItem(SOCIAL_DOWNLOAD_TASKS_KEY, JSON.stringify([expiredTask]));
    useDownloadQueueStore.getState().hydrateFromStorage();

    expect(useDownloadQueueStore.getState().tasks).toHaveLength(1);

    const resolveSpy = vi
      .spyOn(apiClient, 'resolveSocialVideo')
      .mockResolvedValue({
        platform: 'douyin',
        videoId: '555',
        title: 'Expired Link Video',
        author: 'Creator',
        durationSec: 30,
        coverUrl: 'https://example.com/new-cover.jpg',
        downloadUrl: 'https://cdn.example.com/fallback.mp4',
        defaultQualityId: '1080p',
        qualities: [
          {
            id: '1080p',
            label: '1080p Full HD',
            downloadUrl: 'https://cdn.example.com/fresh-1080p.mp4',
            sizeBytes: 2048,
          },
        ],
        filename: 'BuSub_expired.mp4',
      });

    const downloadSpy = vi
      .spyOn(apiClient, 'downloadSocialVideoFile')
      .mockImplementation(async ({ downloadUrl, filename }) => {
        if (downloadUrl.includes('expired-token')) {
          throw new Error('HTTP 403 Forbidden: signature expired');
        }
        return new File(['fresh-mp4'], filename, { type: 'video/mp4' });
      });

    const promise = useDownloadQueueStore
      .getState()
      .redownloadTask('dl_expired', { saveToDisk: false, openStudio: true });
    expect(promise).not.toBeNull();
    const file = await promise!;

    expect(file.name).toBe('BuSub_expired.mp4');
    expect(resolveSpy).toHaveBeenCalledWith('https://v.douyin.com/fresh555/');
    expect(downloadSpy).toHaveBeenCalledTimes(2);
    expect(downloadSpy.mock.calls[1]?.[0].downloadUrl).toBe(
      'https://cdn.example.com/fresh-1080p.mp4',
    );
    expect(useDownloadQueueStore.getState().tasks[0]?.status).toBe('completed');
    expect(useDownloadQueueStore.getState().tasks[0]?.downloadUrl).toBe(
      'https://cdn.example.com/fresh-1080p.mp4',
    );
  });
});
