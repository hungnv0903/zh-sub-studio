'use client';

import { useState } from 'react';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  TRANSLATION_PRESET_LABELS,
  type PronounRule,
  type TranslationPresetId,
} from '@/lib/types';

interface SeriesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateSeries: (payload: {
    title: string;
    preset: TranslationPresetId;
    pronounRules: PronounRule[];
  }) => Promise<void>;
}

const PRESET_ENTRIES = Object.entries(TRANSLATION_PRESET_LABELS) as Array<
  [TranslationPresetId, string]
>;

export function SeriesDialog({
  open,
  onOpenChange,
  onCreateSeries,
}: SeriesDialogProps) {
  const [title, setTitle] = useState('');
  const [preset, setPreset] = useState<TranslationPresetId>('xianxia_costume');
  const [rules, setRules] = useState<PronounRule[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addRule = () => {
    setRules((prev) => [
      ...prev,
      { speaker: '', listener: '', selfPronoun: '', addressPronoun: '' },
    ]);
  };

  const updateRule = (index: number, patch: Partial<PronounRule>) => {
    setRules((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  const removeRule = (index: number) => {
    setRules((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError('Vui lòng nhập tên bộ phim.');
      return;
    }

    const cleanRules = rules.filter(
      (r) =>
        r.speaker.trim() &&
        r.listener.trim() &&
        r.selfPronoun.trim() &&
        r.addressPronoun.trim(),
    );

    setSubmitting(true);
    setError(null);
    try {
      await onCreateSeries({
        title: title.trim(),
        preset,
        pronounRules: cleanRules,
      });
      setTitle('');
      setPreset('xianxia_costume');
      setRules([]);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Tạo bộ phim thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="size-4" />
            Tạo bộ phim mới (Series & Ma trận xưng hô)
          </DialogTitle>
          <DialogDescription>
            Từ điển và quy tắc xưng hô của bộ phim sẽ được tự động kế thừa cho mọi tập mới tải lên.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="series-title-input" className="text-xs font-medium text-muted-foreground">
                Tên bộ phim
              </label>
              <Input
                id="series-title-input"
                placeholder="Ví dụ: Tiên Nghịch"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Preset mặc định</span>
              <Select
                value={preset}
                onValueChange={(value) => {
                  if (value) setPreset(value as TranslationPresetId);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{TRANSLATION_PRESET_LABELS[preset]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PRESET_ENTRIES.map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Ma trận xưng hô (tùy chọn)
              </span>
              <Button type="button" variant="outline" size="sm" onClick={addRule}>
                <Plus className="size-3.5" />
                Thêm cặp
              </Button>
            </div>

            {rules.length === 0 ? (
              <p className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                Chưa có quy tắc xưng hô. Ví dụ: Lâm Phàm → Sư tôn: tự xưng &quot;đồ nhi&quot;, gọi &quot;sư tôn&quot;.
              </p>
            ) : (
              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                {rules.map((rule, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-1.5">
                    <Input
                      placeholder="Người nói"
                      value={rule.speaker}
                      onChange={(e) => updateRule(idx, { speaker: e.target.value })}
                    />
                    <Input
                      placeholder="Người nghe"
                      value={rule.listener}
                      onChange={(e) => updateRule(idx, { listener: e.target.value })}
                    />
                    <Input
                      placeholder="Tự xưng"
                      value={rule.selfPronoun}
                      onChange={(e) => updateRule(idx, { selfPronoun: e.target.value })}
                    />
                    <Input
                      placeholder="Gọi là"
                      value={rule.addressPronoun}
                      onChange={(e) => updateRule(idx, { addressPronoun: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Xóa quy tắc xưng hô"
                      onClick={() => removeRule(idx)}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error ? (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Đang lưu...' : 'Tạo bộ phim'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
