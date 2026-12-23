'use client';

import { useState } from 'react';
import { ScanText } from 'lucide-react';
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
import type { BlurBoxConfig } from '@/lib/subtitle-style';
import type { SubtitleCue } from '@/lib/types';

interface HardsubOcrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  videoFile: File | null;
  cropBox: BlurBoxConfig;
  geminiApiKey?: string;
  onComplete: (cues: SubtitleCue[]) => void;
}

const MAX_SAMPLED_FRAMES = 60;

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Không thể seek khung hình video.'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.currentTime = timeSec;
  });
}

export function HardsubOcrDialog({
  open,
  onOpenChange,
  videoFile,
  cropBox,
  geminiApiKey,
  onComplete,
}: HardsubOcrDialogProps) {
  const [intervalSec, setIntervalSec] = useState(1.5);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleRunOcr = async () => {
    if (!videoFile) {
      setError('Vui lòng chọn video cục bộ trước khi tách Hardsub OCR.');
      return;
    }

    setRunning(true);
    setError(null);
    setProgress(5);
    setStage('Đang cắt khung hình vùng Cover Box trên trình duyệt...');

    const objectUrl = URL.createObjectURL(videoFile);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Không đọc được metadata video.'));
      });

      const duration = video.duration || 0;
      const sx = Math.max(0, Math.round(cropBox.x * video.videoWidth));
      const sy = Math.max(0, Math.round(cropBox.y * video.videoHeight));
      const sw = Math.max(32, Math.round(cropBox.width * video.videoWidth));
      const sh = Math.max(24, Math.round(cropBox.height * video.videoHeight));

      const targetW = Math.min(960, sw);
      const targetH = Math.max(24, Math.round((sh / sw) * targetW));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

      const timestampsSec: number[] = [];
      for (let t = 0; t < duration && timestampsSec.length < MAX_SAMPLED_FRAMES; t += intervalSec) {
        timestampsSec.push(t);
      }

      const frames: Array<{ timestampMs: number; imageBase64: string; mimeType: string }> = [];
      for (let i = 0; i < timestampsSec.length; i++) {
        const t = timestampsSec[i]!;
        await seekVideo(video, t);
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        frames.push({
          timestampMs: Math.round(t * 1000),
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
        });
        setProgress(Math.round(((i + 1) / timestampsSec.length) * 60));
      }

      setStage(`Đang gửi ${frames.length} khung hình cắt nhỏ qua Gemini Vision OCR...`);
      setProgress(70);

      const response = await apiClient.extractOcrFrames(
        frames,
        Math.round(intervalSec * 1000),
        geminiApiKey,
      );

      if (response.cues.length === 0) {
        throw new Error('Không phát hiện được phụ đề cứng tiếng Trung trong vùng đã chọn.');
      }

      setProgress(100);
      setStage(`Hoàn tất! Đã tách được ${response.cues.length} dòng phụ đề.`);
      onComplete(response.cues);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Hardsub OCR thất bại.');
      setStage('');
    } finally {
      URL.revokeObjectURL(objectUrl);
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
          <DialogTitle className="flex items-center gap-2">
            <ScanText className="size-4" />
            Tách Hardsub OCR (vùng Cover Box)
          </DialogTitle>
          <DialogDescription>
            Trình duyệt chỉ cắt ảnh JPEG nhỏ đúng vùng Cover Box (tối đa {MAX_SAMPLED_FRAMES} khung hình) gửi qua Gemini Vision — không upload video gốc.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="space-y-1.5">
            <span className="text-muted-foreground">Chu kỳ lấy mẫu khung hình</span>
            <div className="grid grid-cols-3 gap-1.5">
              {[1.0, 1.5, 2.0].map((val) => (
                <Button
                  key={val}
                  type="button"
                  size="sm"
                  variant={intervalSec === val ? 'default' : 'outline'}
                  disabled={running}
                  onClick={() => setIntervalSec(val)}
                >
                  Mỗi {val}s
                </Button>
              ))}
            </div>
          </div>

          {stage ? (
            <div className="space-y-1.5">
              <div className="flex justify-between text-muted-foreground">
                <span>{stage}</span>
                <span className="font-mono">{progress}%</span>
              </div>
              <Progress value={progress} />
            </div>
          ) : null}

          {error ? (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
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
            onClick={() => void handleRunOcr()}
          >
            {running ? 'Đang quét OCR...' : 'Bắt đầu quét Hardsub'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
