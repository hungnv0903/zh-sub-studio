'use client';

import { useState } from 'react';
import { AudioLines, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { apiClient } from '@/lib/api-client';
import { extractCompressedAudioRange } from '@/lib/audio-extractor';
import type { SourceLanguage, SubtitleCue } from '@/lib/types';

interface RangeAsrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  videoFile: File | null;
  videoDurationMs: number;
  currentTimeMs: number;
  cues: SubtitleCue[];
  sourceLanguage: SourceLanguage;
  groqApiKey?: string;
  geminiApiKey?: string;
  onComplete: (nextCues: SubtitleCue[], addedCount: number, modelLabel: string) => void;
}

function formatMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseTimeToSec(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    return Math.max(0, Number(clean));
  }
  const parts = clean.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }
  if (parts.length === 2) {
    return parts[0]! * 60 + parts[1]!;
  }
  if (parts.length === 3) {
    return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  }
  return null;
}

export function RangeAsrDialog({
  open,
  onOpenChange,
  projectId,
  videoFile,
  videoDurationMs,
  currentTimeMs,
  cues,
  sourceLanguage,
  groqApiKey,
  geminiApiKey,
  onComplete,
}: RangeAsrDialogProps) {
  const durationSec = Math.max(1, Math.round(videoDurationMs / 1000));
  const firstCueStartSec = cues[0] ? Math.ceil((cues[0].startMs + 400) / 1000) : 0;
  const hasIntroGap = cues.length > 0 && (cues[0]?.startMs ?? 0) >= 3_000;

  const [startInput, setStartInput] = useState(() =>
    hasIntroGap ? '00:00' : formatMmSs(Math.floor(currentTimeMs / 1000)),
  );
  const [endInput, setEndInput] = useState(() =>
    hasIntroGap
      ? formatMmSs(
          Math.min(Math.max(5, firstCueStartSec), Math.min(durationSec, 120)),
        )
      : formatMmSs(
          Math.max(
            Math.floor(currentTimeMs / 1000) + 5,
            Math.min(durationSec, Math.floor(currentTimeMs / 1000) + 30),
          ),
        ),
  );
  const [engine, setEngine] = useState<'accurate' | 'gemini'>('accurate');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [vocalBoost, setVocalBoost] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleRun = async () => {
    if (!videoFile) {
      setError('Vui lòng chọn file video cục bộ trước khi quét bù giọng.');
      return;
    }

    const startSec = parseTimeToSec(startInput);
    const endSec = parseTimeToSec(endInput);
    if (startSec === null || endSec === null || endSec <= startSec) {
      setError('Khoảng thời gian không hợp lệ. Ví dụ: 00:00 đến 00:35.');
      return;
    }

    if (endSec - startSec > 240) {
      setError('Mỗi lần quét bù tối đa 4 phút (240 giây) để đạt độ chính xác cao nhất.');
      return;
    }

    setRunning(true);
    setError(null);
    setProgress(8);
    setStage('Đang cắt đoạn âm thanh & lọc rõ giọng nói trên trình duyệt...');

    try {
      const audioSlice = await extractCompressedAudioRange({
        videoFile,
        startSec,
        endSec,
        vocalBoost,
        onProgress: (pct, msg) => {
          setProgress(Math.round(pct * 0.45));
          setStage(msg);
        },
      });

      setProgress(58);
      setStage(
        engine === 'gemini'
          ? 'Đang nhận diện giọng xuyên nhạc nền bằng Gemini Audio...'
          : 'Đang nhận diện giọng độ chính xác cao (Whisper Large v3)...',
      );

      const res = await apiClient.rescueAudioRange(
        projectId,
        {
          audioFile: audioSlice,
          startOffsetMs: Math.round(startSec * 1000),
          endOffsetMs: Math.round(endSec * 1000),
          engine,
          mode,
          sourceLanguage,
        },
        groqApiKey,
        geminiApiKey,
      );

      setProgress(100);
      if (res.addedCount === 0) {
        setStage('');
        setError(
          engine === 'accurate'
            ? 'Không phát hiện thêm lời thoại mới trong đoạn này. Bạn hãy thử chuyển sang "Gemini Audio (Xuyên nhạc nền)" hoặc dùng nút OCR nếu đoạn này chỉ có chữ trên hình.'
            : 'Không phát hiện thêm giọng nói trong đoạn này (có thể đoạn này chỉ có nhạc nền & chữ cứng — hãy dùng nút OCR).',
        );
        return;
      }

      onComplete(res.project.cues, res.addedCount, res.model);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Quét bù giọng ASR thất bại.',
      );
      setStage('');
    } finally {
      setRunning(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!running) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading text-base">
            <AudioLines className="size-4 text-primary" />
            Quét bù giọng nói (ASR theo đoạn)
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Cắt riêng đoạn bị sót (như phần giới thiệu đầu có nhạc nền to), lọc rõ giọng nói trên trình duyệt rồi nhận diện bằng model chính xác cao và gộp vào phụ đề hiện tại.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          {/* Quick range presets */}
          <div className="flex flex-wrap gap-1.5">
            {hasIntroGap ? (
              <button
                type="button"
                disabled={running}
                onClick={() => {
                  setStartInput('00:00');
                  setEndInput(formatMmSs(Math.min(Math.max(5, firstCueStartSec), Math.min(durationSec, 120))));
                  setMode('merge');
                }}
                className="inline-flex items-center gap-1 rounded-full bg-primary/15 border border-primary/40 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/25 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                Đoạn đầu trống (00:00 → {formatMmSs(firstCueStartSec)})
              </button>
            ) : null}
            <button
              type="button"
              disabled={running}
              onClick={() => {
                const start = Math.floor(currentTimeMs / 1000);
                setStartInput(formatMmSs(start));
                setEndInput(formatMmSs(Math.min(durationSec, start + 30)));
              }}
              className="rounded-full bg-surface-high px-2.5 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-highest cursor-pointer"
            >
              Từ vị trí phát +30s
            </button>
            {durationSec > 30 ? (
              <button
                type="button"
                disabled={running}
                onClick={() => {
                  setStartInput(formatMmSs(Math.max(0, durationSec - 30)));
                  setEndInput(formatMmSs(durationSec));
                }}
                className="rounded-full bg-surface-high px-2.5 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-highest cursor-pointer"
              >
                30s cuối video
              </button>
            ) : null}
          </div>

          {/* Start / End inputs */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-on-surface-variant">
                Từ (mm:ss)
              </span>
              <input
                type="text"
                disabled={running}
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                placeholder="00:00"
                className="w-full rounded-lg bg-surface-container px-3 py-1.5 font-mono text-xs text-on-surface border border-outline-variant/60 focus:outline-none focus:border-primary"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-on-surface-variant">
                Đến (mm:ss)
              </span>
              <input
                type="text"
                disabled={running}
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                placeholder="00:35"
                className="w-full rounded-lg bg-surface-container px-3 py-1.5 font-mono text-xs text-on-surface border border-outline-variant/60 focus:outline-none focus:border-primary"
              />
            </label>
          </div>

          {/* Engine picker */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-on-surface-variant">
              Bộ nhận diện giọng nói
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={running}
                onClick={() => setEngine('accurate')}
                className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                  engine === 'accurate'
                    ? 'border-primary bg-primary-container/50'
                    : 'border-outline-variant bg-surface-container hover:bg-surface-high'
                }`}
              >
                <p className="font-semibold text-on-surface">Whisper Large v3</p>
                <p className="mt-0.5 text-[10px] text-on-surface-variant leading-snug">
                  Bản 32 lớp chính xác cao, tự dự phòng Gemini nếu trả rỗng.
                </p>
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setEngine('gemini')}
                className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                  engine === 'gemini'
                    ? 'border-primary bg-primary-container/50'
                    : 'border-outline-variant bg-surface-container hover:bg-surface-high'
                }`}
              >
                <p className="font-semibold text-on-surface">Gemini Audio</p>
                <p className="mt-0.5 text-[10px] text-on-surface-variant leading-snug">
                  Nghe xuyên nhạc nền lớn &amp; tiếng gió mạnh tốt nhất.
                </p>
              </button>
            </div>
          </div>

          {/* Mode + Vocal Boost */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container p-2.5">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-surface-low">
              <button
                type="button"
                disabled={running}
                onClick={() => setMode('merge')}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  mode === 'merge'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Gộp thêm
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setMode('replace')}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  mode === 'replace'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Thay đoạn này
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-on-surface cursor-pointer select-none">
              <input
                type="checkbox"
                checked={vocalBoost}
                disabled={running}
                onChange={(e) => setVocalBoost(e.target.checked)}
                className="accent-primary h-3.5 w-3.5"
              />
              <span>Lọc nhạc nền mạnh</span>
            </label>
          </div>

          {stage ? (
            <div className="space-y-1.5 rounded-xl bg-surface-container/80 p-2.5 border border-primary/30">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-on-surface truncate">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                  <span className="truncate">{stage}</span>
                </span>
                <span className="font-mono text-primary shrink-0">{progress}%</span>
              </div>
              <Progress value={progress} />
            </div>
          ) : null}

          {error ? (
            <p className="rounded-xl border border-coral/40 bg-coral-container/40 px-3 py-2 text-[11px] text-on-coral-container leading-relaxed">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={running}
            onClick={() => onOpenChange(false)}
          >
            Đóng
          </Button>
          <Button
            type="button"
            disabled={running || !videoFile}
            onClick={() => void handleRun()}
          >
            {running ? 'Đang quét...' : 'Bắt đầu quét bù giọng'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
