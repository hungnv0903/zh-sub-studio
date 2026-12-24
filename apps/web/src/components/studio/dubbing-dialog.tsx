'use client';

import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiClient } from '@/lib/api-client';
import type { SubtitleCue } from '@/lib/types';

interface DubbingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cues: SubtitleCue[];
}

export function DubbingDialog({ open, onOpenChange, cues }: DubbingDialogProps) {
  const [voice, setVoice] = useState('vi-VN-HoaiMyNeural');
  const [ratePercent, setRatePercent] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const previewText = cues
    .slice(0, 8)
    .map((c) => c.vi?.trim())
    .filter(Boolean)
    .join('. ');

  const handleSynthesize = async () => {
    if (!previewText) {
      setError('Chưa có lời thoại tiếng Việt để tạo giọng đọc.');
      return;
    }

    setGenerating(true);
    setError(null);
    try {
      const blob = await apiClient.synthesizeDubbing({
        text: previewText,
        voice,
        ratePercent,
      });
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(URL.createObjectURL(blob));
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Tạo giọng đọc lồng tiếng thất bại.',
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Volume2 className="size-4" />
            Lồng tiếng AI tiếng Việt (Edge-TTS miễn phí)
          </DialogTitle>
          <DialogDescription>
            Tạo nhanh track giọng đọc tiếng Việt miễn phí từ các câu phụ đề đã dịch (không cần API key).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <div className="space-y-1.5">
            <span className="text-muted-foreground">Giọng đọc</span>
            <Select
              value={voice}
              onValueChange={(value) => {
                if (value) setVoice(value);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {voice === 'vi-VN-NamMinhNeural'
                    ? 'Nam Minh (Nam — Trầm ấm)'
                    : 'Hoài My (Nữ — Tự nhiên)'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vi-VN-HoaiMyNeural">
                  Hoài My (Nữ — Tự nhiên)
                </SelectItem>
                <SelectItem value="vi-VN-NamMinhNeural">
                  Nam Minh (Nam — Trầm ấm)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>Tốc độ đọc</span>
              <span className="font-mono">
                {ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`}
              </span>
            </div>
            <input
              type="range"
              min={-30}
              max={40}
              step={5}
              value={ratePercent}
              onChange={(e) => setRatePercent(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>

          {audioUrl ? (
            <audio controls src={audioUrl} className="w-full" />
          ) : null}

          {error ? (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Đóng
          </Button>
          <Button disabled={generating || !previewText} onClick={handleSynthesize}>
            {generating ? 'Đang tạo giọng...' : 'Tạo giọng đọc nghe thử'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
