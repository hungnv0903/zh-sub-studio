import { temporal } from 'zundo';
import { create } from 'zustand';
import {
  DEFAULT_BLUR_BOX,
  DEFAULT_DUBBING_CONFIG,
  DEFAULT_OVERLAY_CONFIG,
  DEFAULT_SUBTITLE_STYLE,
  DEFAULT_VIDEO_EDIT,
  STYLE_PRESETS,
  type BlurBoxConfig,
  type DubbingConfig,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';
import type { StudioConfigSnapshot } from './types';

const STYLE_DRAFT_PREFIX = 'busub:studio-style-draft:v1:';

interface PersistedStyleDraft {
  dirty: boolean;
  snapshot: StudioConfigSnapshot;
}

function getDraftKey(projectId: string): string {
  return `${STYLE_DRAFT_PREFIX}${projectId}`;
}

function writeDraft(projectId: string | null, snapshot: StudioConfigSnapshot): void {
  if (!projectId || typeof window === 'undefined') return;
  try {
    const payload: PersistedStyleDraft = { dirty: true, snapshot };
    window.localStorage.setItem(getDraftKey(projectId), JSON.stringify(payload));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

function readDraft(projectId: string): PersistedStyleDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedStyleDraft>;
    if (!parsed.snapshot || typeof parsed.dirty !== 'boolean') return null;
    return {
      dirty: parsed.dirty,
      snapshot: parsed.snapshot,
    };
  } catch {
    return null;
  }
}

function clearDraft(projectId: string | null): void {
  if (!projectId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getDraftKey(projectId));
  } catch {
    // Ignore errors
  }
}

function mergeSnapshot(
  source?: Partial<StudioConfigSnapshot> | null,
): Required<StudioConfigSnapshot> {
  return {
    activePresetId: source?.activePresetId ?? STYLE_PRESETS[0]!.id,
    style: source?.style
      ? { ...DEFAULT_SUBTITLE_STYLE, ...source.style }
      : { ...DEFAULT_SUBTITLE_STYLE },
    blurBox: source?.blurBox
      ? { ...DEFAULT_BLUR_BOX, ...source.blurBox }
      : { ...DEFAULT_BLUR_BOX },
    videoEdit: source?.videoEdit
      ? { ...DEFAULT_VIDEO_EDIT, ...source.videoEdit }
      : { ...DEFAULT_VIDEO_EDIT },
    overlay: source?.overlay
      ? { ...DEFAULT_OVERLAY_CONFIG, ...source.overlay }
      : { ...DEFAULT_OVERLAY_CONFIG },
    dubbing: source?.dubbing
      ? { ...DEFAULT_DUBBING_CONFIG, ...source.dubbing }
      : { ...DEFAULT_DUBBING_CONFIG },
  };
}

interface StudioStyleState extends Required<StudioConfigSnapshot> {
  projectId: string | null;
  dirty: boolean;
  loadForProject: (
    projectId: string,
    serverConfig?: StudioConfigSnapshot | null,
  ) => void;
  getSnapshot: () => Required<StudioConfigSnapshot>;
  markDirty: () => void;
  markSaved: () => void;
  clearProjectDraft: (projectId: string) => void;
  applyTemplateSnapshot: (snapshot: StudioConfigSnapshot) => void;
  setPreset: (presetId: string) => void;
  updateStyle: (patch: Partial<SubtitleStyle>) => void;
  updateBlurBox: (patch: Partial<BlurBoxConfig>) => void;
  updateVideoEdit: (patch: Partial<VideoEditConfig>) => void;
  updateOverlay: (patch: Partial<OverlayConfig>) => void;
  updateDubbing: (patch: Partial<DubbingConfig>) => void;
  resetStyle: () => void;
}

export const useEditorStyleStore = create<StudioStyleState>()(
  temporal(
    (set, get) => ({
      projectId: null,
      dirty: false,
      activePresetId: STYLE_PRESETS[0]!.id,
      style: DEFAULT_SUBTITLE_STYLE,
      blurBox: DEFAULT_BLUR_BOX,
      videoEdit: DEFAULT_VIDEO_EDIT,
      overlay: DEFAULT_OVERLAY_CONFIG,
      dubbing: DEFAULT_DUBBING_CONFIG,
      loadForProject: (projectId, serverConfig) => {
        const draft = readDraft(projectId);
        // Prefer unsaved local draft if user reloaded before clicking Save
        const source = draft?.dirty ? draft.snapshot : serverConfig;
        const merged = mergeSnapshot(source);
        set({
          projectId,
          dirty: Boolean(draft?.dirty),
          ...merged,
        });
      },
      getSnapshot: () => {
        const s = get();
        return {
          activePresetId: s.activePresetId,
          style: s.style,
          blurBox: s.blurBox,
          videoEdit: s.videoEdit,
          overlay: s.overlay,
          dubbing: s.dubbing,
        };
      },
      markDirty: () => {
        const s = get();
        const snapshot: Required<StudioConfigSnapshot> = {
          activePresetId: s.activePresetId,
          style: s.style,
          blurBox: s.blurBox,
          videoEdit: s.videoEdit,
          overlay: s.overlay,
          dubbing: s.dubbing,
        };
        writeDraft(s.projectId, snapshot);
        set({ dirty: true });
      },
      markSaved: () => {
        const { projectId } = get();
        clearDraft(projectId);
        set({ dirty: false });
      },
      clearProjectDraft: (projectId) => {
        clearDraft(projectId);
      },
      applyTemplateSnapshot: (snapshot) => {
        set((state) => {
          const merged = mergeSnapshot(snapshot);
          // Preserve current video's trim range so applying a channel template never clips a new video
          const next: Required<StudioConfigSnapshot> = {
            ...merged,
            videoEdit: {
              ...merged.videoEdit,
              trimStartMs: state.videoEdit.trimStartMs,
              trimEndMs: state.videoEdit.trimEndMs,
            },
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        });
      },
      setPreset: (presetId) => {
        const preset = STYLE_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: preset.id,
            style: {
              ...preset.style,
              fontSizeRatio: state.style.fontSizeRatio,
            },
            blurBox: state.blurBox,
            videoEdit: state.videoEdit,
            overlay: state.overlay,
            dubbing: state.dubbing,
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        });
      },
      updateStyle: (patch) =>
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: 'custom',
            style: { ...state.style, ...patch },
            blurBox: state.blurBox,
            videoEdit: state.videoEdit,
            overlay: state.overlay,
            dubbing: state.dubbing,
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        }),
      updateBlurBox: (patch) =>
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: state.activePresetId,
            style: state.style,
            blurBox: { ...state.blurBox, ...patch },
            videoEdit: state.videoEdit,
            overlay: state.overlay,
            dubbing: state.dubbing,
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        }),
      updateVideoEdit: (patch) =>
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: state.activePresetId,
            style: state.style,
            blurBox: state.blurBox,
            videoEdit: { ...state.videoEdit, ...patch },
            overlay: state.overlay,
            dubbing: state.dubbing,
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        }),
      updateOverlay: (patch) =>
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: state.activePresetId,
            style: state.style,
            blurBox: state.blurBox,
            videoEdit: state.videoEdit,
            overlay: { ...state.overlay, ...patch },
            dubbing: state.dubbing,
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        }),
      updateDubbing: (patch) =>
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: state.activePresetId,
            style: state.style,
            blurBox: state.blurBox,
            videoEdit: state.videoEdit,
            overlay: state.overlay,
            dubbing: { ...state.dubbing, ...patch },
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        }),
      resetStyle: () =>
        set((state) => {
          const next: Required<StudioConfigSnapshot> = {
            activePresetId: STYLE_PRESETS[0]!.id,
            style: { ...DEFAULT_SUBTITLE_STYLE },
            blurBox: { ...DEFAULT_BLUR_BOX },
            videoEdit: { ...DEFAULT_VIDEO_EDIT },
            overlay: { ...DEFAULT_OVERLAY_CONFIG },
            dubbing: { ...DEFAULT_DUBBING_CONFIG },
          };
          writeDraft(state.projectId, next);
          return { ...next, dirty: true };
        }),
    }),
    {
      limit: 50,
      partialize: (state) => ({
        activePresetId: state.activePresetId,
        style: state.style,
        blurBox: state.blurBox,
        videoEdit: state.videoEdit,
        overlay: state.overlay,
        dubbing: state.dubbing,
      }),
    },
  ),
);
