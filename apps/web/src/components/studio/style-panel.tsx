'use client';

import { useRef } from 'react';
import {
  Eye,
  EyeOff,
  Image as ImageIcon,
  Redo2,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useEditorStyleStore } from '@/lib/editor-store';
import {
  STYLE_PRESETS,
  type AspectRatioPreset,
  type SubtitleAnimation,
} from '@/lib/subtitle-style';
import { msToSrtTime } from '@/lib/subtitle-time';

interface StylePanelProps {
  currentTimeMs: number;
  durationMs: number;
  logoFile: File | null;
  onSelectLogoFile: (file: File | null) => void;
}

const ASPECT_OPTIONS: Array<{ value: AspectRatioPreset; label: string }> = [
  { value: 'original', label: 'Gốc' },
  { value: '9:16', label: '9:16' },
  { value: '16:9', label: '16:9' },
  { value: '1:1', label: '1:1' },
];

export function StylePanel({
  currentTimeMs,
  durationMs,
  logoFile,
  onSelectLogoFile,
}: StylePanelProps) {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const activePresetId = useEditorStyleStore((s) => s.activePresetId);
  const style = useEditorStyleStore((s) => s.style);
  const blurBox = useEditorStyleStore((s) => s.blurBox);
  const videoEdit = useEditorStyleStore((s) => s.videoEdit);
  const overlay = useEditorStyleStore((s) => s.overlay);
  const setPreset = useEditorStyleStore((s) => s.setPreset);
  const updateStyle = useEditorStyleStore((s) => s.updateStyle);
  const updateBlurBox = useEditorStyleStore((s) => s.updateBlurBox);
  const updateVideoEdit = useEditorStyleStore((s) => s.updateVideoEdit);
  const updateOverlay = useEditorStyleStore((s) => s.updateOverlay);
  const resetStyle = useEditorStyleStore((s) => s.resetStyle);

  const handleUndo = () => {
    useEditorStyleStore.temporal.getState().undo();
  };

  const handleRedo = () => {
    useEditorStyleStore.temporal.getState().redo();
  };

  return (
    <div className="space-y-3">
      {/* 1-Click Presets */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-semibold">Preset 1-Click</CardTitle>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Hoàn tác style"
              onClick={handleUndo}
            >
              <Undo2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Làm lại style"
              onClick={handleRedo}
            >
              <Redo2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Khôi phục mặc định"
              onClick={resetStyle}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-1.5">
          {STYLE_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setPreset(preset.id)}
                className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-left text-xs transition-colors ${
                  active
                    ? 'border-primary bg-primary/5 font-medium text-foreground'
                    : 'hover:bg-muted/60 text-muted-foreground'
                }`}
              >
                <span className="truncate">{preset.label}</span>
                <Badge variant="outline" className="ml-1 h-4 px-1 text-[9px]">
                  {preset.badge}
                </Badge>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {/* Cover Box (Default bottom 20% for Chinese hardsubs) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-semibold">Che sub gốc</CardTitle>
          <Button
            type="button"
            variant={blurBox.enabled ? 'default' : 'outline'}
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => updateBlurBox({ enabled: !blurBox.enabled })}
          >
            {blurBox.enabled ? (
              <>
                <Eye className="size-3" /> Đang bật
              </>
            ) : (
              <>
                <EyeOff className="size-3" /> Đang tắt
              </>
            )}
          </Button>
        </CardHeader>
        <CardContent className="space-y-2.5 text-xs">
          {blurBox.enabled ? (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-xs"
                  variant={blurBox.mode === 'blur' ? 'default' : 'outline'}
                  onClick={() => updateBlurBox({ mode: 'blur' })}
                >
                  Làm mờ (Blur)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-xs"
                  variant={blurBox.mode === 'solid' ? 'default' : 'outline'}
                  onClick={() => updateBlurBox({ mode: 'solid' })}
                >
                  Hộp màu đặc
                </Button>
              </div>

              {blurBox.mode === 'blur' ? (
                <div className="space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Độ mờ Gaussian</span>
                    <span className="font-mono">{blurBox.blurStrength}px</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={40}
                    step={2}
                    value={blurBox.blurStrength}
                    onChange={(e) =>
                      updateBlurBox({ blurStrength: Number(e.target.value) })
                    }
                    className="w-full accent-primary"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Màu nền che</span>
                    <Input
                      type="color"
                      value={blurBox.solidColor}
                      onChange={(e) =>
                        updateBlurBox({ solidColor: e.target.value })
                      }
                      className="h-7 w-14 p-0.5"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Độ đục</span>
                      <span className="font-mono">
                        {Math.round(blurBox.solidOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={blurBox.solidOpacity}
                      onChange={(e) =>
                        updateBlurBox({ solidOpacity: Number(e.target.value) })
                      }
                      className="w-full accent-primary"
                    />
                  </div>
                </div>
              )}

              <div className="font-mono text-[10px] text-muted-foreground">
                x:{Math.round(blurBox.x * 100)}% y:{Math.round(blurBox.y * 100)}% w:
                {Math.round(blurBox.width * 100)}% h:{Math.round(blurBox.height * 100)}%
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">
              Bật để che phụ đề Trung gốc ở 20% đáy video (kéo thả trực tiếp trên màn hình).
            </p>
          )}
        </CardContent>
      </Card>

      {/* 4 Basic Video Tools */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Dựng Video cơ bản</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {/* 1. Aspect Ratio */}
          <div className="space-y-1.5">
            <span className="text-muted-foreground">Tỷ lệ khung hình</span>
            <div className="grid grid-cols-4 gap-1">
              {ASPECT_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  size="sm"
                  className="h-7 px-1 text-[11px]"
                  variant={videoEdit.aspectRatio === opt.value ? 'default' : 'outline'}
                  onClick={() => updateVideoEdit({ aspectRatio: opt.value })}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          {/* 2. Trim Range */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Cắt đoạn (Trim)</span>
              <button
                type="button"
                className="text-[10px] text-primary underline"
                onClick={() => updateVideoEdit({ trimStartMs: 0, trimEndMs: null })}
              >
                Đặt lại
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 font-mono text-[10px]"
                onClick={() =>
                  updateVideoEdit({
                    trimStartMs: Math.min(
                      currentTimeMs,
                      (videoEdit.trimEndMs ?? durationMs) - 500,
                    ),
                  })
                }
              >
                Đầu: {msToSrtTime(videoEdit.trimStartMs).slice(3, 8)}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 font-mono text-[10px]"
                onClick={() =>
                  updateVideoEdit({
                    trimEndMs: Math.max(videoEdit.trimStartMs + 500, currentTimeMs),
                  })
                }
              >
                Cuối: {msToSrtTime(videoEdit.trimEndMs ?? durationMs).slice(3, 8)}
              </Button>
            </div>
          </div>

          {/* 3. Volume / Mute */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Âm lượng gốc</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={() => updateVideoEdit({ muted: !videoEdit.muted })}
              >
                {videoEdit.muted ? (
                  <>
                    <VolumeX className="size-3.5 text-destructive" /> Tắt tiếng
                  </>
                ) : (
                  <>
                    <Volume2 className="size-3.5" /> {Math.round(videoEdit.volume * 100)}%
                  </>
                )}
              </Button>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              disabled={videoEdit.muted}
              value={videoEdit.volume}
              onChange={(e) => updateVideoEdit({ volume: Number(e.target.value) })}
              className="w-full accent-primary"
            />
          </div>

          {/* 4. Pinned Title & Logo Watermark */}
          <div className="space-y-2 border-t pt-2.5">
            <span className="block text-muted-foreground">Tiêu đề cố định (tùy chọn)</span>
            <Input
              placeholder="VD: Tập 12 - Kết thúc bất ngờ!"
              value={overlay.titleText}
              onChange={(e) => updateOverlay({ titleText: e.target.value })}
              className="h-8 text-xs"
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => onSelectLogoFile(e.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 flex-1 gap-1 text-xs"
                onClick={() => logoInputRef.current?.click()}
              >
                <ImageIcon className="size-3.5" />
                {logoFile ? logoFile.name : 'Chèn Logo / Watermark'}
              </Button>
              {logoFile ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onSelectLogoFile(null)}
                >
                  Xóa
                </Button>
              ) : null}
            </div>

            {logoFile ? (
              <div className="space-y-1">
                <div className="flex justify-between text-muted-foreground">
                  <span>Kích thước logo</span>
                  <span className="font-mono">{Math.round(overlay.logoScale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.3}
                  step={0.01}
                  value={overlay.logoScale}
                  onChange={(e) =>
                    updateOverlay({ logoScale: Number(e.target.value) })
                  }
                  className="w-full accent-primary"
                />
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Typography & Colors */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Kiểu chữ phụ đề</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>Cỡ chữ</span>
              <span className="font-mono">{(style.fontSizeRatio * 100).toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={0.025}
              max={0.09}
              step={0.002}
              value={style.fontSizeRatio}
              onChange={(e) => updateStyle({ fontSizeRatio: Number(e.target.value) })}
              className="w-full accent-primary"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="block text-muted-foreground">Màu chữ</span>
              <Input
                type="color"
                value={style.color}
                onChange={(e) => updateStyle({ color: e.target.value })}
                className="h-8 p-1"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-muted-foreground">Viền</span>
              <Input
                type="color"
                value={style.strokeColor}
                onChange={(e) => updateStyle({ strokeColor: e.target.value })}
                className="h-8 p-1"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-muted-foreground">Bóng</span>
              <Input
                type="color"
                value={style.shadowColor}
                onChange={(e) => updateStyle({ shadowColor: e.target.value })}
                className="h-8 p-1"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant={style.bold ? 'default' : 'outline'}
              onClick={() => updateStyle({ bold: !style.bold })}
            >
              Chữ đậm
            </Button>
            <Button
              type="button"
              size="sm"
              variant={style.backgroundEnabled ? 'default' : 'outline'}
              onClick={() =>
                updateStyle({ backgroundEnabled: !style.backgroundEnabled })
              }
            >
              Hộp nền chữ
            </Button>
          </div>

          {style.backgroundEnabled ? (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Màu hộp</span>
                <Input
                  type="color"
                  value={style.backgroundColor}
                  onChange={(e) => updateStyle({ backgroundColor: e.target.value })}
                  className="h-7 w-14 p-0.5"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-muted-foreground">
                  <span>Độ mờ hộp</span>
                  <span className="font-mono">
                    {Math.round(style.backgroundOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={style.backgroundOpacity}
                  onChange={(e) =>
                    updateStyle({ backgroundOpacity: Number(e.target.value) })
                  }
                  className="w-full accent-primary"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex justify-between text-muted-foreground">
                <span>Độ dày viền</span>
                <span className="font-mono">
                  {(style.strokeWidthRatio * 1000).toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.012}
                step={0.001}
                value={style.strokeWidthRatio}
                onChange={(e) =>
                  updateStyle({ strokeWidthRatio: Number(e.target.value) })
                }
                className="w-full accent-primary"
              />
            </div>
          )}

          <div className="space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>Vị trí dọc (Y)</span>
              <span className="font-mono">{Math.round(style.positionY * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.94}
              step={0.01}
              value={style.positionY}
              onChange={(e) => updateStyle({ positionY: Number(e.target.value) })}
              className="w-full accent-primary"
            />
          </div>

          <div className="space-y-1.5 border-t pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Hiệu ứng xuất hiện</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                Ctrl+Z / Y
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  ['none', 'Tắt'],
                  ['fade', 'Fade'],
                  ['pop', 'Pop-in'],
                  ['karaoke', 'Karaoke'],
                ] as Array<[SubtitleAnimation, string]>
              ).map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  className="h-7 px-1 text-[11px]"
                  variant={(style.animation ?? 'none') === value ? 'default' : 'outline'}
                  onClick={() => updateStyle({ animation: value })}
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-muted-foreground">Màu nhấn (*từ khóa*)</span>
              <Input
                type="color"
                value={style.highlightColor ?? '#22D3EE'}
                onChange={(e) => updateStyle({ highlightColor: e.target.value })}
                className="h-7 w-14 p-0.5"
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
