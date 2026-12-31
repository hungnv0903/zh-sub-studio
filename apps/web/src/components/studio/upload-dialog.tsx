'use client';

import { useState } from 'react';
import { UploadCloud } from 'lucide-react';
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
  SOURCE_LANGUAGE_LABELS,
  TARGET_LANGUAGE_LABELS,
  TRANSLATION_PRESET_LABELS,
  type SeriesItem,
  type SourceLanguage,
  type TargetLanguage,
  type TranslationPresetId,
} from '@/lib/types';

interface UploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  seriesList: SeriesItem[];
  onUpload: (params: {
    file: File;
    title?: string;
    preset: TranslationPresetId;
    sourceLanguage: SourceLanguage;
    targetLanguage: TargetLanguage;
    seriesId?: string;
  }) => Promise<void>;
}

const PRESET_ENTRIES = Object.entries(TRANSLATION_PRESET_LABELS) as Array<
  [TranslationPresetId, string]
>;
const SOURCE_LANG_ENTRIES = Object.entries(SOURCE_LANGUAGE_LABELS) as Array<
  [SourceLanguage, string]
>;
const TARGET_LANG_ENTRIES = Object.entries(TARGET_LANGUAGE_LABELS) as Array<
  [TargetLanguage, string]
>;

export function UploadDialog({
  open,
  onOpenChange,
  seriesList,
  onUpload,
}: UploadDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [preset, setPreset] = useState<TranslationPresetId>('xianxia_costume');
  const [sourceLanguage, setSourceLanguage] = useState<SourceLanguage>('zh');
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>('vi');
  const [seriesId, setSeriesId] = useState<string>('none');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setFile(null);
    setTitle('');
    setPreset('xianxia_costume');
    setSourceLanguage('zh');
    setTargetLanguage('vi');
    setSeriesId('none');
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) {
      setError('Vui lòng chọn file .srt hoặc .ass.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onUpload({
        file,
        title: title.trim() || undefined,
        preset,
        sourceLanguage,
        targetLanguage,
        seriesId: seriesId === 'none' ? undefined : seriesId,
      });
      reset();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Tải lên thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UploadCloud className="size-4" />
            Tải lên phụ đề mới (.srt / .ass)
          </DialogTitle>
          <DialogDescription>
            Hệ thống tự động nhận diện bảng mã (GBK, GB2312, Big5, UTF-8 BOM) và lọc sạch thẻ rác.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="subtitle-file-input" className="text-xs font-medium text-muted-foreground">
              Tệp phụ đề tiếng Trung
            </label>
            <Input
              id="subtitle-file-input"
              type="file"
              accept=".srt,.ass"
              onChange={(e) => {
                const selected = e.target.files?.[0] ?? null;
                setFile(selected);
                if (selected && !title.trim()) {
                  setTitle(selected.name.replace(/\.(srt|ass)$/i, ''));
                }
              }}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="project-title-input" className="text-xs font-medium text-muted-foreground">
              Tên tập / dự án
            </label>
            <Input
              id="project-title-input"
              placeholder="Ví dụ: Phàm Nhân Tu Tiên - Tập 01"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Ngôn ngữ gốc</span>
              <Select
                value={sourceLanguage}
                onValueChange={(value) => {
                  if (value) setSourceLanguage(value as SourceLanguage);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{SOURCE_LANGUAGE_LABELS[sourceLanguage]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SOURCE_LANG_ENTRIES.map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Phụ đề đầu ra</span>
              <Select
                value={targetLanguage}
                onValueChange={(value) => {
                  if (value) setTargetLanguage(value as TargetLanguage);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{TARGET_LANGUAGE_LABELS[targetLanguage]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {TARGET_LANG_ENTRIES.map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Thể loại & văn phong</span>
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

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Gắn bộ phim (tùy chọn)</span>
              <Select
                value={seriesId}
                onValueChange={(value) => setSeriesId(value ?? 'none')}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {seriesId === 'none'
                      ? 'Không gắn bộ phim'
                      : (seriesList.find((s) => s._id === seriesId)?.title ??
                        'Không gắn bộ phim')}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Không gắn bộ phim</SelectItem>
                  {seriesList.map((series) => (
                    <SelectItem key={series._id} value={series._id}>
                      {series.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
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
            <Button type="submit" disabled={submitting || !file}>
              {submitting ? 'Đang xử lý...' : 'Tải lên & Phân tích'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
