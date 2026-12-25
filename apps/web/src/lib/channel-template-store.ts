import type { StudioConfigSnapshot } from './types';

const DB_NAME = 'busub-channel-templates';
const DB_VERSION = 1;
const STORE_NAME = 'templates';

export interface ChannelTemplateRecord {
  id: string;
  name: string;
  createdAt: number;
  snapshot: StudioConfigSnapshot;
  logoFile: File | null;
}

function openTemplatesDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listChannelTemplates(): Promise<ChannelTemplateRecord[]> {
  const db = await openTemplatesDb();
  if (!db) return [];
  try {
    const items = await new Promise<ChannelTemplateRecord[]>((resolve) => {
      const list: ChannelTemplateRecord[] = [];
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(list);
          return;
        }
        const val = cursor.value as Partial<ChannelTemplateRecord> | null;
        if (val && typeof val.id === 'string' && typeof val.name === 'string' && val.snapshot) {
          list.push({
            id: val.id,
            name: val.name,
            createdAt: typeof val.createdAt === 'number' ? val.createdAt : 0,
            snapshot: val.snapshot,
            logoFile: val.logoFile instanceof File ? val.logoFile : null,
          });
        }
        cursor.continue();
      };
      req.onerror = () => resolve(list);
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function saveChannelTemplate(params: {
  name: string;
  snapshot: StudioConfigSnapshot;
  logoFile: File | null;
}): Promise<ChannelTemplateRecord> {
  const cleanName = params.name.trim() || 'Mẫu kênh mới';
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const record: ChannelTemplateRecord = {
    id,
    name: cleanName,
    createdAt: Date.now(),
    snapshot: structuredClone(params.snapshot),
    logoFile: params.logoFile,
  };

  const db = await openTemplatesDb();
  if (!db) return record;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore storage errors
  } finally {
    db.close();
  }
  return record;
}

export async function deleteChannelTemplate(id: string): Promise<void> {
  const db = await openTemplatesDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore errors
  } finally {
    db.close();
  }
}
