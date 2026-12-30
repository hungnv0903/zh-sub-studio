const DB_NAME = 'busub-local-media';
const DB_VERSION = 3;
const VIDEO_STORE_NAME = 'project-videos';
const DUBBING_STORE_NAME = 'project-dubbing';
const EXPORT_STORE_NAME = 'project-exports';
const MAX_CACHED_VIDEOS = 5;
const MAX_CACHED_EXPORTS = 3;

interface StoredMediaRecord {
  file: File;
  updatedAt: number;
  size: number;
}

export type StoredDubbingProvider = 'azure' | 'edge' | 'google' | 'google-fallback';

export interface StoredDubbingClip {
  cueId: number;
  hash: string;
  blob: Blob;
  durationMs: number;
  provider?: StoredDubbingProvider;
}

export interface StoredDubbingCache {
  updatedAt: number;
  clips: Record<number, StoredDubbingClip>;
  masterWavBlob: Blob | null;
  totalBytes: number;
}

export interface StoredExportCache {
  updatedAt: number;
  blob: Blob;
  size: number;
  signature: string;
  isSample: boolean;
  engine: 'hybrid' | 'ffmpeg';
  quality: 'high' | 'balanced';
  resolution?: 'original' | '720p';
  fpsMode?: 'auto30' | 'source';
  filename: string;
}

export interface LocalMediaUsage {
  count: number;
  totalBytes: number;
}

function isStoredRecord(value: unknown): value is StoredMediaRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    'file' in value &&
    (value as StoredMediaRecord).file instanceof File &&
    typeof (value as StoredMediaRecord).updatedAt === 'number'
  );
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(VIDEO_STORE_NAME)) {
          db.createObjectStore(VIDEO_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(DUBBING_STORE_NAME)) {
          db.createObjectStore(DUBBING_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(EXPORT_STORE_NAME)) {
          db.createObjectStore(EXPORT_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneOldEntries(
  db: IDBDatabase,
  storeName: string,
  maxEntries: number,
): Promise<void> {
  try {
    const entries = await new Promise<Array<{ key: IDBValidKey; updatedAt: number }>>(
      (resolve) => {
        const list: Array<{ key: IDBValidKey; updatedAt: number }> = [];
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve(list);
            return;
          }
          const val = cursor.value as { updatedAt?: number } | null;
          const updatedAt =
            val && typeof val === 'object' && typeof val.updatedAt === 'number'
              ? val.updatedAt
              : 0;
          list.push({ key: cursor.key, updatedAt });
          cursor.continue();
        };
        req.onerror = () => resolve(list);
      },
    );

    if (entries.length <= maxEntries) return;

    entries.sort((a, b) => a.updatedAt - b.updatedAt);
    const toRemove = entries.slice(0, entries.length - maxEntries);

    await new Promise<void>((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const item of toRemove) {
        store.delete(item.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Persists a user's local video File strictly client-side in IndexedDB
 * (never uploaded to the backend), keeping at most MAX_CACHED_VIDEOS most recent items.
 */
export async function saveLocalVideoForProject(
  projectId: string,
  file: File,
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  try {
    const record: StoredMediaRecord = {
      file,
      updatedAt: Date.now(),
      size: file.size,
    };
    await new Promise<void>((resolve) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readwrite');
      tx.objectStore(VIDEO_STORE_NAME).put(record, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneOldEntries(db, VIDEO_STORE_NAME, MAX_CACHED_VIDEOS);
  } catch {
    // Ignore storage quota or private-browsing failures
  } finally {
    db.close();
  }
}

export async function loadLocalVideoForProject(
  projectId: string,
): Promise<File | null> {
  const db = await openMediaDb();
  if (!db) return null;
  try {
    const raw = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readonly');
      const req = tx.objectStore(VIDEO_STORE_NAME).get(projectId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });

    if (isStoredRecord(raw)) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(VIDEO_STORE_NAME, 'readwrite');
        tx.objectStore(VIDEO_STORE_NAME).put(
          { ...raw, updatedAt: Date.now() },
          projectId,
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return raw.file;
    }

    if (raw instanceof File) {
      return raw;
    }

    return null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function deleteLocalVideoForProject(
  projectId: string,
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const storeNames = db.objectStoreNames.contains(EXPORT_STORE_NAME)
        ? [VIDEO_STORE_NAME, DUBBING_STORE_NAME, EXPORT_STORE_NAME]
        : [VIDEO_STORE_NAME, DUBBING_STORE_NAME];
      const tx = db.transaction(storeNames, 'readwrite');
      tx.objectStore(VIDEO_STORE_NAME).delete(projectId);
      tx.objectStore(DUBBING_STORE_NAME).delete(projectId);
      if (db.objectStoreNames.contains(EXPORT_STORE_NAME)) {
        tx.objectStore(EXPORT_STORE_NAME).delete(projectId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  } finally {
    db.close();
  }
}

export async function saveDubbingCacheForProject(
  projectId: string,
  clips: Record<number, StoredDubbingClip>,
  masterWavBlob: Blob | null,
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  try {
    let totalBytes = masterWavBlob ? masterWavBlob.size : 0;
    for (const clip of Object.values(clips)) {
      totalBytes += clip.blob.size;
    }
    const record: StoredDubbingCache = {
      updatedAt: Date.now(),
      clips,
      masterWavBlob,
      totalBytes,
    };
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DUBBING_STORE_NAME, 'readwrite');
      tx.objectStore(DUBBING_STORE_NAME).put(record, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneOldEntries(db, DUBBING_STORE_NAME, MAX_CACHED_VIDEOS);
  } catch {
    // Ignore quota errors
  } finally {
    db.close();
  }
}

export async function loadDubbingCacheForProject(
  projectId: string,
): Promise<StoredDubbingCache | null> {
  const db = await openMediaDb();
  if (!db) return null;
  try {
    const raw = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(DUBBING_STORE_NAME, 'readonly');
      const req = tx.objectStore(DUBBING_STORE_NAME).get(projectId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    if (
      raw &&
      typeof raw === 'object' &&
      'clips' in raw &&
      typeof (raw as StoredDubbingCache).clips === 'object'
    ) {
      return raw as StoredDubbingCache;
    }
    return null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function deleteDubbingCacheForProject(
  projectId: string,
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DUBBING_STORE_NAME, 'readwrite');
      tx.objectStore(DUBBING_STORE_NAME).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  } finally {
    db.close();
  }
}

export async function saveExportCacheForProject(
  projectId: string,
  data: Omit<StoredExportCache, 'updatedAt' | 'size'>,
): Promise<StoredExportCache> {
  const record: StoredExportCache = {
    ...data,
    size: data.blob.size,
    updatedAt: Date.now(),
  };
  const db = await openMediaDb();
  if (!db) return record;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(EXPORT_STORE_NAME, 'readwrite');
      tx.objectStore(EXPORT_STORE_NAME).put(record, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneOldEntries(db, EXPORT_STORE_NAME, MAX_CACHED_EXPORTS);
  } catch {
    // Ignore quota errors
  } finally {
    db.close();
  }
  return record;
}

export async function loadExportCacheForProject(
  projectId: string,
): Promise<StoredExportCache | null> {
  const db = await openMediaDb();
  if (!db) return null;
  try {
    const raw = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(EXPORT_STORE_NAME, 'readonly');
      const req = tx.objectStore(EXPORT_STORE_NAME).get(projectId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    if (
      raw &&
      typeof raw === 'object' &&
      'blob' in raw &&
      (raw as StoredExportCache).blob instanceof Blob &&
      typeof (raw as StoredExportCache).signature === 'string'
    ) {
      return raw as StoredExportCache;
    }
    return null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function deleteExportCacheForProject(
  projectId: string,
): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(EXPORT_STORE_NAME, 'readwrite');
      tx.objectStore(EXPORT_STORE_NAME).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  } finally {
    db.close();
  }
}

export interface CachedProjectFlags {
  videoIds: Set<string>;
  dubbingIds: Set<string>;
  exportIds: Set<string>;
}

/**
 * Reads only IndexedDB keys (zero blob I/O) so the Home Project Library can
 * display instant badges for local video, AI dubbing, and cached MP4 exports.
 */
export async function listCachedProjectFlags(): Promise<CachedProjectFlags> {
  const empty: CachedProjectFlags = {
    videoIds: new Set(),
    dubbingIds: new Set(),
    exportIds: new Set(),
  };
  const db = await openMediaDb();
  if (!db) return empty;
  try {
    const stores = [VIDEO_STORE_NAME, DUBBING_STORE_NAME, EXPORT_STORE_NAME].filter(
      (name) => db.objectStoreNames.contains(name),
    );
    if (stores.length === 0) return empty;

    return await new Promise<CachedProjectFlags>((resolve) => {
      const result: CachedProjectFlags = {
        videoIds: new Set(),
        dubbingIds: new Set(),
        exportIds: new Set(),
      };
      const tx = db.transaction(stores, 'readonly');

      if (stores.includes(VIDEO_STORE_NAME)) {
        const req = tx.objectStore(VIDEO_STORE_NAME).getAllKeys();
        req.onsuccess = () => {
          for (const key of req.result ?? []) result.videoIds.add(String(key));
        };
      }
      if (stores.includes(DUBBING_STORE_NAME)) {
        const req = tx.objectStore(DUBBING_STORE_NAME).getAllKeys();
        req.onsuccess = () => {
          for (const key of req.result ?? []) result.dubbingIds.add(String(key));
        };
      }
      if (stores.includes(EXPORT_STORE_NAME)) {
        const req = tx.objectStore(EXPORT_STORE_NAME).getAllKeys();
        req.onsuccess = () => {
          for (const key of req.result ?? []) result.exportIds.add(String(key));
        };
      }

      tx.oncomplete = () => resolve(result);
      tx.onerror = () => resolve(result);
    });
  } catch {
    return empty;
  } finally {
    db.close();
  }
}

export async function getLocalMediaUsage(): Promise<LocalMediaUsage> {
  const db = await openMediaDb();
  if (!db) return { count: 0, totalBytes: 0 };
  try {
    return await new Promise<LocalMediaUsage>((resolve) => {
      let count = 0;
      let totalBytes = 0;
      const storeNames = db.objectStoreNames.contains(EXPORT_STORE_NAME)
        ? [VIDEO_STORE_NAME, EXPORT_STORE_NAME]
        : [VIDEO_STORE_NAME];
      const tx = db.transaction(storeNames, 'readonly');
      const req = tx.objectStore(VIDEO_STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const val = cursor.value;
        if (isStoredRecord(val)) {
          count++;
          totalBytes += val.size;
        } else if (val instanceof File) {
          count++;
          totalBytes += val.size;
        }
        cursor.continue();
      };
      if (db.objectStoreNames.contains(EXPORT_STORE_NAME)) {
        const eReq = tx.objectStore(EXPORT_STORE_NAME).openCursor();
        eReq.onsuccess = () => {
          const cursor = eReq.result;
          if (!cursor) return;
          const val = cursor.value as Partial<StoredExportCache> | null;
          if (val && typeof val.size === 'number') {
            totalBytes += val.size;
          }
          cursor.continue();
        };
      }
      tx.oncomplete = () => resolve({ count, totalBytes });
      tx.onerror = () => resolve({ count, totalBytes });
    });
  } catch {
    return { count: 0, totalBytes: 0 };
  } finally {
    db.close();
  }
}

export async function clearAllLocalVideos(): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const storeNames = db.objectStoreNames.contains(EXPORT_STORE_NAME)
        ? [VIDEO_STORE_NAME, DUBBING_STORE_NAME, EXPORT_STORE_NAME]
        : [VIDEO_STORE_NAME, DUBBING_STORE_NAME];
      const tx = db.transaction(storeNames, 'readwrite');
      tx.objectStore(VIDEO_STORE_NAME).clear();
      tx.objectStore(DUBBING_STORE_NAME).clear();
      if (db.objectStoreNames.contains(EXPORT_STORE_NAME)) {
        tx.objectStore(EXPORT_STORE_NAME).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore errors
  } finally {
    db.close();
  }
}
