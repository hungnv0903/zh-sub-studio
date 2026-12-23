'use client';

import { useRef, useState } from 'react';
import { Film, Sparkles, UploadCloud, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  TRANSLATION_PRESET_LABELS,
  type SeriesItem,
  type TranslationPresetId,
} from '@/lib/types';

interface VideoFirstDropzoneProps {
  seriesList: SeriesItem[];
  processing: boolean;
  progress: number;
  stage: string;
  error: string | null;
  onStartVideoPipeline: (params: {
    videoFile: File;
    title?: string;
    preset: TranslationPresetId;
    seriesId?: string;
    autoTranslate: boolean;
  }) => Promise<void>;
  onOpenSrtUpload: () => void;
}

const PRESET_ENTRIES = Object.entries(TRANSLATION_PRESET_LABELS) as Array<
  [TranslationPresetId, string]
>;

export function VideoFirstDropzone({
  seriesList,
  processing,
  progress,
  stage,
  error,
  onStartVideoPipeline,
  onOpenSrtUpload,
}: VideoFirstDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [preset, setPreset] = useState<TranslationPresetId>('douyin_entertainment');
  const [seriesId, setSeriesId] = useState('none');
  const [autoTranslate, setAutoTranslate] = useState(true);

  const pickVideo = (file: File | null) => {
    if (!file) return;
    setVideoFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    if (dropped && dropped.type.startsWith('video/')) {
      pickVideo(dropped);
    }
  };

  const handleStart = async () => {
    if (!videoFile) return;
    await onStartVideoPipeline({
      videoFile,
      title: title.trim() || undefined,
      preset,
      seriesId: seriesId === 'none' ? undefined : seriesId,
      autoTranslate,
    });
  };

  return (
    <Card className="mx-auto mt-6 max-w-2xl">
      <CardContent className="space-y-5 p-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => {
            if (!processing) inputRef.current?.click();
          }}
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
            dragging
              ? 'border-primary bg-primary/5'
              : 'border-muted-foreground/25 hover:border-primary/60 hover:bg-muted/30'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="hidden"
            disabled={processing}
            onChange={(e) => pickVideo(e.target.files?.[0] ?? null)}
          />
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Film className="size-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold">
              {videoFile
                ? videoFile.name
                : 'Kéo thả video .MP4 để tự tách & dịch phụ đề'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {videoFile
                ? `Kích thước gốc: ${(videoFile.size / 1024 / 1024).toFixed(1)} MB (giữ nguyên trên máy, chỉ upload audio nén nhẹ cho ASR)`
                : 'Video giữ 100% cục bộ via URL.createObjectURL → ffmpeg.wasm tách audio 16kHz mono → Groq Whisper ASR → Dịch ngữ cảnh Gemini.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-1">
            <span className="text-xs font-medium text-muted-foreground">Tên dự án</span>
            <Input
              placeholder="Tên tập / video..."
              value={title}
              disabled={processing}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Preset văn phong</span>
            <Select
              value={preset}
              onValueChange={(value) => {
                if (value) setPreset(value as TranslationPresetId);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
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

          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Bộ phim (tùy chọn)</span>
            <Select
              value={seriesId}
              onValueChange={(value) => setSeriesId(value ?? 'none')}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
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

        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={autoTranslate}
            disabled={processing}
            onChange={(e) => setAutoTranslate(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span>
            Tự động dịch ngay sang tiếng Việt sau khi Groq Whisper tách sub xong (bỏ chọn nếu muốn duyệt Glossary trước)
          </span>
        </label>

        {stage ? (
          <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium">
                <Wand2 className="size-3.5 text-primary" />
                {stage}
              </span>
              <span className="font-mono text-muted-foreground">{progress}%</span>
            </div>
            <Progress value={progress} />
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={processing}
            onClick={onOpenSrtUpload}
          >
            <UploadCloud className="size-3.5" />
            Hoặc tải file .srt / .ass có sẵn
          </Button>
          <Button
            type="button"
            disabled={processing || !videoFile}
            onClick={() => void handleStart()}
          >
            <Sparkles className="size-4" />
            {processing ? 'Đang xử lý Video-first...' : 'Tách Sub & Mở Studio'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
