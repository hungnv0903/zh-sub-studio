import { temporal } from 'zundo';
import { create } from 'zustand';
import {
  DEFAULT_BLUR_BOX,
  DEFAULT_OVERLAY_CONFIG,
  DEFAULT_SUBTITLE_STYLE,
  DEFAULT_VIDEO_EDIT,
  STYLE_PRESETS,
  type BlurBoxConfig,
  type OverlayConfig,
  type SubtitleStyle,
  type VideoEditConfig,
} from './subtitle-style';

interface StudioStyleState {
  activePresetId: string;
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  videoEdit: VideoEditConfig;
  overlay: OverlayConfig;
  setPreset: (presetId: string) => void;
  updateStyle: (patch: Partial<SubtitleStyle>) => void;
  updateBlurBox: (patch: Partial<BlurBoxConfig>) => void;
  updateVideoEdit: (patch: Partial<VideoEditConfig>) => void;
  updateOverlay: (patch: Partial<OverlayConfig>) => void;
  resetStyle: () => void;
}

export const useEditorStyleStore = create<StudioStyleState>()(
  temporal(
    (set) => ({
      activePresetId: STYLE_PRESETS[0]!.id,
      style: DEFAULT_SUBTITLE_STYLE,
      blurBox: DEFAULT_BLUR_BOX,
      videoEdit: DEFAULT_VIDEO_EDIT,
      overlay: DEFAULT_OVERLAY_CONFIG,
      setPreset: (presetId) => {
        const preset = STYLE_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        set({
          activePresetId: preset.id,
          style: { ...preset.style },
        });
      },
      updateStyle: (patch) =>
        set((state) => ({
          activePresetId: 'custom',
          style: { ...state.style, ...patch },
        })),
      updateBlurBox: (patch) =>
        set((state) => ({
          blurBox: { ...state.blurBox, ...patch },
        })),
      updateVideoEdit: (patch) =>
        set((state) => ({
          videoEdit: { ...state.videoEdit, ...patch },
        })),
      updateOverlay: (patch) =>
        set((state) => ({
          overlay: { ...state.overlay, ...patch },
        })),
      resetStyle: () =>
        set({
          activePresetId: STYLE_PRESETS[0]!.id,
          style: { ...DEFAULT_SUBTITLE_STYLE },
          blurBox: { ...DEFAULT_BLUR_BOX },
          videoEdit: { ...DEFAULT_VIDEO_EDIT },
          overlay: { ...DEFAULT_OVERLAY_CONFIG },
        }),
    }),
    { limit: 50 },
  ),
);
