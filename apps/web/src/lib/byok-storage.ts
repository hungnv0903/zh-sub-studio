const STORAGE_KEY = 'zh-sub-studio:byok-gemini-key:v1';

export function readByokApiKey(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveByokApiKey(key: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const trimmed = key.trim();
    if (!trimmed) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
