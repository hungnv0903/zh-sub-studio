const DB_NAME = 'busub-local-media';
const DB_VERSION = 1;
const STORE_NAME = 'project-videos';
const MAX_CACHED_VIDEOS = 5;

interface StoredMediaRecord {
  file: File;
  updatedAt: number;
  size: number;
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
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneOldEntries(db: IDBDatabase, maxEntries: number): Promise<void> {
  try {
    const entries = await new Promise<Array<{ key: IDBValidKey; updatedAt: number }>>(
      (resolve) => {
        const list: Array<{ key: IDBValidKey; updatedAt: number }> = [];
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve(list);
            return;
          }
          const val = cursor.value;
          const updatedAt = isStoredRecord(val) ? val.updatedAt : 0;
          list.push({ key: cursor.key, updatedAt });
          cursor.continue();
        };
        req.onerror = () => resolve(list);
      },
    );

    if (entries.length <= maxEntries) return;

    // Sort oldest first and remove excess entries
    entries.sort((a, b) => a.updatedAt - b.updatedAt);
    const toRemove = entries.slice(0, entries.length - maxEntries);

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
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
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneOldEntries(db, MAX_CACHED_VIDEOS);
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
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(projectId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });

    if (isStoredRecord(raw)) {
      // Touch LRU timestamp in background
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(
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
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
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
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ count, totalBytes });
          return;
        }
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
      req.onerror = () => resolve({ count: 0, totalBytes: 0 });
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
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore errors
  } finally {
    db.close();
  }
}
