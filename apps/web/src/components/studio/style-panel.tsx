'use client';

import { Eye, EyeOff, RotateCcw, Undo2, Redo2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useEditorStyleStore } from '@/lib/editor-store';
import { STYLE_PRESETS } from '@/lib/subtitle-style';

export function StylePanel() {
  const activePresetId = useEditorStyleStore((s) => s.activePresetId);
  const style = useEditorStyleStore((s) => s.style);
  const blurBox = useEditorStyleStore((s) => s.blurBox);
  const setPreset = useEditorStyleStore((s) => s.setPreset);
  const updateStyle = useEditorStyleStore((s) => s.updateStyle);
  const updateBlurBox = useEditorStyleStore((s) => s.updateBlurBox);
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

      {/* Typography & Colors */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Kiểu chữ phụ đề</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>Cỡ chữ (theo chiều cao video)</span>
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
              Chữ đậm (Bold)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={style.backgroundEnabled ? 'default' : 'outline'}
              onClick={() =>
                updateStyle({ backgroundEnabled: !style.backgroundEnabled })
              }
            >
              Hộp nền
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
                <span>Độ dày viền (Stroke)</span>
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
        </CardContent>
      </Card>

      {/* Blur Box for Hardsub */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-semibold">Che sub gốc (Blur Box)</CardTitle>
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
        <CardContent className="space-y-2 text-xs">
          <p className="text-muted-foreground">
            Kéo và thay đổi kích thước khung mờ trực tiếp trên video để che sub Trung dính cứng.
          </p>
          {blurBox.enabled ? (
            <div className="space-y-1">
              <div className="flex justify-between text-muted-foreground">
                <span>Độ mờ</span>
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
              <div className="pt-1 font-mono text-[10px] text-muted-foreground">
                x:{Math.round(blurBox.x * 100)}% y:{Math.round(blurBox.y * 100)}% w:
                {Math.round(blurBox.width * 100)}% h:{Math.round(blurBox.height * 100)}%
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
