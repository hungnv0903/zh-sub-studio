import { create } from 'zustand';
import type { StudioConfigSnapshot, SubtitleCue } from './types';

const MAX_HISTORY_ENTRIES = 60;
const STYLE_MERGE_WINDOW_MS = 450;
const CUE_TEXT_MERGE_WINDOW_MS = 600;

export interface StudioHistoryEntry {
  kind: 'style' | 'cues';
  label: string;
  mergeKey?: string;
  timestamp: number;
  beforeStyle?: Required<StudioConfigSnapshot>;
  afterStyle?: Required<StudioConfigSnapshot>;
  beforeCues?: SubtitleCue[];
  afterCues?: SubtitleCue[];
}

function cloneSnapshot<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

interface StudioHistoryState {
  projectId: string | null;
  past: StudioHistoryEntry[];
  future: StudioHistoryEntry[];

  resetForProject: (projectId: string | null) => void;
  recordStyleChange: (params: {
    before: Required<StudioConfigSnapshot>;
    after: Required<StudioConfigSnapshot>;
    label: string;
    mergeKey?: string;
  }) => void;
  recordCuesChange: (params: {
    before: SubtitleCue[];
    after: SubtitleCue[];
    label: string;
    mergeKey?: string;
  }) => void;
  popUndo: () => StudioHistoryEntry | null;
  popRedo: () => StudioHistoryEntry | null;
}

export const useStudioHistoryStore = create<StudioHistoryState>((set, get) => ({
  projectId: null,
  past: [],
  future: [],

  resetForProject: (projectId) => {
    set({ projectId, past: [], future: [] });
  },

  recordStyleChange: ({ before, after, label, mergeKey }) => {
    const now = Date.now();
    const afterClone = cloneSnapshot(after);
    set((state) => {
      const last = state.past[state.past.length - 1];
      if (
        mergeKey &&
        last &&
        last.kind === 'style' &&
        last.mergeKey === mergeKey &&
        now - last.timestamp <= STYLE_MERGE_WINDOW_MS
      ) {
        const merged: StudioHistoryEntry = {
          ...last,
          afterStyle: afterClone,
          timestamp: now,
        };
        return {
          past: [...state.past.slice(0, -1), merged],
          future: [],
        };
      }

      const entry: StudioHistoryEntry = {
        kind: 'style',
        label,
        mergeKey,
        timestamp: now,
        beforeStyle: cloneSnapshot(before),
        afterStyle: afterClone,
      };
      const nextPast = [...state.past, entry];
      if (nextPast.length > MAX_HISTORY_ENTRIES) {
        nextPast.splice(0, nextPast.length - MAX_HISTORY_ENTRIES);
      }
      return { past: nextPast, future: [] };
    });
  },

  recordCuesChange: ({ before, after, label, mergeKey }) => {
    const now = Date.now();
    const afterClone = cloneSnapshot(after);
    set((state) => {
      const last = state.past[state.past.length - 1];
      if (
        mergeKey &&
        last &&
        last.kind === 'cues' &&
        last.mergeKey === mergeKey &&
        now - last.timestamp <= CUE_TEXT_MERGE_WINDOW_MS
      ) {
        const merged: StudioHistoryEntry = {
          ...last,
          afterCues: afterClone,
          timestamp: now,
        };
        return {
          past: [...state.past.slice(0, -1), merged],
          future: [],
        };
      }

      const entry: StudioHistoryEntry = {
        kind: 'cues',
        label,
        mergeKey,
        timestamp: now,
        beforeCues: cloneSnapshot(before),
        afterCues: afterClone,
      };
      const nextPast = [...state.past, entry];
      if (nextPast.length > MAX_HISTORY_ENTRIES) {
        nextPast.splice(0, nextPast.length - MAX_HISTORY_ENTRIES);
      }
      return { past: nextPast, future: [] };
    });
  },

  popUndo: () => {
    const { past, future } = get();
    if (past.length === 0) return null;
    const entry = past[past.length - 1]!;
    set({
      past: past.slice(0, -1),
      future: [...future, entry],
    });
    return entry;
  },

  popRedo: () => {
    const { past, future } = get();
    if (future.length === 0) return null;
    const entry = future[future.length - 1]!;
    set({
      past: [...past, entry],
      future: future.slice(0, -1),
    });
    return entry;
  },
}));
