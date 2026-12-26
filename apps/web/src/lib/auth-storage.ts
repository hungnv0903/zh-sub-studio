import type { AuthUser } from './types';

const AUTH_STORAGE_KEY = 'busub:auth:v1';
const REMEMBERED_CRED_KEY = 'busub:remembered-login:v1';
const KEYSTORE_DB = 'busub-auth-keystore';
const KEYSTORE_STORE = 'keys';
const AES_KEY_ID = 'login-remember-aes-gcm';

export interface StoredAuthSession {
  token: string;
  user: AuthUser;
  remember?: boolean;
}

export interface RememberedCredentials {
  email: string;
  password: string;
}

function parseSessionRaw(raw: string | null): StoredAuthSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
    if (!parsed.token || !parsed.user?.id || !parsed.user?.email) {
      return null;
    }
    return {
      token: parsed.token,
      user: parsed.user,
      remember: parsed.remember,
    };
  } catch {
    return null;
  }
}

export function readAuthSession(): StoredAuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const sessionOnly = parseSessionRaw(
      window.sessionStorage.getItem(AUTH_STORAGE_KEY),
    );
    if (sessionOnly) return { ...sessionOnly, remember: false };

    const persisted = parseSessionRaw(
      window.localStorage.getItem(AUTH_STORAGE_KEY),
    );
    if (persisted) return { ...persisted, remember: true };
    return null;
  } catch {
    return null;
  }
}

export function saveAuthSession(
  session: StoredAuthSession,
  remember: boolean = true,
): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify({
      token: session.token,
      user: session.user,
      remember,
    });
    if (remember) {
      window.localStorage.setItem(AUTH_STORAGE_KEY, serialized);
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(AUTH_STORAGE_KEY, serialized);
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore errors
  }
}

export function readAuthToken(): string {
  return readAuthSession()?.token ?? '';
}

function openKeystoreDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(KEYSTORE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
          db.createObjectStore(KEYSTORE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getOrCreateLocalAesKey(): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return null;
  }
  const db = await openKeystoreDb();
  if (!db) return null;

  try {
    const existing = await new Promise<CryptoKey | null>((resolve) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readonly');
      const req = tx.objectStore(KEYSTORE_STORE).get(AES_KEY_ID);
      req.onsuccess = () =>
        resolve(req.result instanceof CryptoKey ? req.result : null);
      req.onerror = () => resolve(null);
    });
    if (existing) return existing;

    // Non-extractable AES-256-GCM key stays inside browser IndexedDB
    const generated = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    await new Promise<void>((resolve) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
      tx.objectStore(KEYSTORE_STORE).put(generated, AES_KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    return generated;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return window.btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encrypts remembered email + password with a browser-local non-extractable
 * AES-256-GCM CryptoKey (never stores plaintext passwords in localStorage).
 */
export async function saveRememberedCredentials(
  email: string,
  password: string,
): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const key = await getOrCreateLocalAesKey();
    if (!key) {
      // Fallback on non-secure contexts: remember email only, never plaintext password
      window.localStorage.setItem(
        REMEMBERED_CRED_KEY,
        JSON.stringify({ mode: 'email-only', email }),
      );
      return;
    }

    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify({ email, password }));
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded,
    );
    window.localStorage.setItem(
      REMEMBERED_CRED_KEY,
      JSON.stringify({
        mode: 'aes-gcm',
        iv: bytesToBase64(iv),
        data: bytesToBase64(new Uint8Array(cipherBuf)),
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export async function loadRememberedCredentials(): Promise<RememberedCredentials | null> {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(REMEMBERED_CRED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      mode?: string;
      email?: string;
      iv?: string;
      data?: string;
    };

    if (parsed.mode === 'email-only' && typeof parsed.email === 'string') {
      return { email: parsed.email, password: '' };
    }

    if (
      parsed.mode === 'aes-gcm' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.data === 'string'
    ) {
      const key = await getOrCreateLocalAesKey();
      if (!key) return null;
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) },
        key,
        base64ToBytes(parsed.data),
      );
      const decoded = JSON.parse(
        new TextDecoder().decode(plainBuf),
      ) as Partial<RememberedCredentials>;
      if (typeof decoded.email === 'string' && typeof decoded.password === 'string') {
        return { email: decoded.email, password: decoded.password };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearRememberedCredentials(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(REMEMBERED_CRED_KEY);
  } catch {
    // Ignore errors
  }
}
