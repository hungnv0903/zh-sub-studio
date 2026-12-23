const GEMINI_KEY_STORAGE = 'zh-sub-studio:byok-gemini-key:v1';
const GROQ_KEY_STORAGE = 'zh-sub-studio:byok-groq-key:v1';

export interface ByokKeys {
  geminiApiKey: string;
  groqApiKey: string;
}

function readItem(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeItem(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = value.trim();
    if (!trimmed) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, trimmed);
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function readByokKeys(): ByokKeys {
  return {
    geminiApiKey: readItem(GEMINI_KEY_STORAGE),
    groqApiKey: readItem(GROQ_KEY_STORAGE),
  };
}

export function saveByokKeys(keys: ByokKeys): void {
  writeItem(GEMINI_KEY_STORAGE, keys.geminiApiKey);
  writeItem(GROQ_KEY_STORAGE, keys.groqApiKey);
}

export function readByokApiKey(): string {
  return readItem(GEMINI_KEY_STORAGE);
}

export function saveByokApiKey(key: string): void {
  writeItem(GEMINI_KEY_STORAGE, key);
}
