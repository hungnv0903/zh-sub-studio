import { temporal } from 'zundo';
import { create } from 'zustand';
import {
  DEFAULT_BLUR_BOX,
  DEFAULT_SUBTITLE_STYLE,
  STYLE_PRESETS,
  type BlurBoxConfig,
  type SubtitleStyle,
} from './subtitle-style';

interface StudioStyleState {
  activePresetId: string;
  style: SubtitleStyle;
  blurBox: BlurBoxConfig;
  setPreset: (presetId: string) => void;
  updateStyle: (patch: Partial<SubtitleStyle>) => void;
  updateBlurBox: (patch: Partial<BlurBoxConfig>) => void;
  resetStyle: () => void;
}

export const useEditorStyleStore = create<StudioStyleState>()(
  temporal(
    (set) => ({
      activePresetId: STYLE_PRESETS[0]!.id,
      style: DEFAULT_SUBTITLE_STYLE,
      blurBox: DEFAULT_BLUR_BOX,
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
      resetStyle: () =>
        set({
          activePresetId: STYLE_PRESETS[0]!.id,
          style: { ...DEFAULT_SUBTITLE_STYLE },
          blurBox: { ...DEFAULT_BLUR_BOX },
        }),
    }),
    { limit: 50 },
  ),
);
