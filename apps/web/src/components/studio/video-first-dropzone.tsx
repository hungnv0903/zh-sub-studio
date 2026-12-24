'use client';

import { useRef, useState } from 'react';
import {
  ArrowRight,
  AudioLines,
  Cpu,
  Film,
  Sparkles,
  UploadCloud,
  Wand2,
} from 'lucide-react';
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
    <section className="rounded-2xl bg-surface-low p-6 lg:p-8 space-y-6 border border-outline-variant/60">
      {/* Drag & Drop Zone */}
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
        className={`group flex cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border border-dashed px-6 py-11 text-center transition-colors ${
          dragging
            ? 'border-primary bg-primary/5'
            : videoFile
              ? 'border-primary/60 bg-surface-lowest'
              : 'border-outline-variant bg-surface-lowest hover:border-primary/70'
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

        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary-container text-primary transition-transform group-hover:scale-105">
          <Film className="h-7 w-7" />
        </div>

        <div className="space-y-1.5 max-w-xl">
          <h2 className="font-heading text-xl font-bold text-on-surface text-balance">
            {videoFile
              ? videoFile.name
              : 'Kéo thả video .MP4 để tự tách & dịch phụ đề'}
          </h2>
          <p className="text-xs text-on-surface-variant text-pretty">
            {videoFile
              ? `Dung lượng gốc: ${(videoFile.size / 1024 / 1024).toFixed(1)} MB — giữ nguyên trên máy, chỉ tải audio 16kHz nén nhẹ lên máy chủ.`
              : 'Video giữ 100% cục bộ trên trình duyệt — không tải video gốc lên máy chủ.'}
          </p>
        </div>

        {/* 3-Step Visual Pipeline Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1.5 font-mono text-[11px] font-medium text-on-surface">
            <Cpu className="h-3.5 w-3.5 text-primary" />
            1. ffmpeg.wasm 16kHz
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-on-surface-variant" />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1.5 font-mono text-[11px] font-medium text-on-surface">
            <AudioLines className="h-3.5 w-3.5 text-sky-accent" />
            2. Groq Whisper ASR
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-on-surface-variant" />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1.5 font-mono text-[11px] font-medium text-on-surface">
            <Sparkles className="h-3.5 w-3.5 text-coral" />
            3. Gemini Ngữ cảnh
          </span>
        </div>
      </div>

      {/* 3-Column Configuration Form */}
      <div className="grid grid-cols-1 gap-4 rounded-xl bg-surface-container p-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            Tên dự án
          </span>
          <input
            type="text"
            placeholder="Tên tập / video..."
            value={title}
            disabled={processing}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg bg-surface-high px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/60 border-0 focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            Preset văn phong
          </span>
          <Select
            value={preset}
            onValueChange={(value) => {
              if (value) setPreset(value as TranslationPresetId);
            }}
          >
            <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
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

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-on-surface-variant">
            Bộ phim (tùy chọn)
          </span>
          <Select
            value={seriesId}
            onValueChange={(value) => setSeriesId(value ?? 'none')}
          >
            <SelectTrigger className="w-full h-9 border-0 bg-surface-high text-on-surface rounded-lg">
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

      {/* Auto-Translate Option */}
      <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-surface-container px-4 py-3 text-sm text-on-surface">
        <input
          type="checkbox"
          checked={autoTranslate}
          disabled={processing}
          onChange={(e) => setAutoTranslate(e.target.checked)}
          className="h-4.5 w-4.5 rounded bg-surface-highest border-outline-variant accent-primary shrink-0"
        />
        <span className="text-xs sm:text-sm leading-snug">
          Tự động dịch ngay sang tiếng Việt sau khi Groq Whisper tách sub xong
          (bỏ chọn nếu muốn duyệt Glossary trước)
        </span>
      </label>

      {stage ? (
        <div className="flex items-center gap-3 rounded-lg bg-surface-container px-3 py-2 border border-outline-variant/60">
          <Wand2 className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="text-xs font-medium text-on-surface truncate flex-1">
            {stage}
          </span>
          <Progress value={progress} className="w-28 sm:w-40 shrink-0" />
          <span className="font-mono text-xs text-primary tabular-nums shrink-0">
            {progress}%
          </span>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-xl border border-coral/40 bg-coral-container/40 px-3.5 py-2.5 text-xs text-on-coral-container">
          {error}
        </p>
      ) : null}

      {/* Action Row */}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          disabled={processing}
          onClick={onOpenSrtUpload}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-high px-5 py-2.5 text-xs font-semibold text-on-surface hover:bg-surface-highest disabled:opacity-50 transition-colors cursor-pointer"
        >
          <UploadCloud className="h-4 w-4" />
          Hoặc tải file .srt / .ass có sẵn
        </button>

        <button
          type="button"
          disabled={processing || !videoFile}
          onClick={() => void handleStart()}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity cursor-pointer"
        >
          <Sparkles className="h-4 w-4" />
          {processing ? 'Đang xử lý...' : 'Tách Sub & Mở Studio'}
        </button>
      </div>
    </section>
  );
}
