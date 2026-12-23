'use client';

import { Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { RewriteOption, SubtitleCue } from '@/lib/types';

interface RewriteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cue: SubtitleCue | null;
  loading: boolean;
  error: string | null;
  options: RewriteOption[];
  onApply: (text: string) => void;
}

const STYLE_LABELS: Record<RewriteOption['style'], string> = {
  shorter: 'Ngắn gọn hơn (giảm CPS)',
  natural: 'Tự nhiên hơn',
  sino_vietnamese: 'Hán Việt hơn',
};

export function RewriteDialog({
  open,
  onOpenChange,
  cue,
  loading,
  error,
  options,
  onApply,
}: RewriteDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4" />
            Gợi ý viết lại nhanh #{cue?.id ?? ''}
          </DialogTitle>
          <DialogDescription>
            AI đề xuất 3 phương án bám theo ngữ cảnh liền kề.
          </DialogDescription>
        </DialogHeader>

        {cue ? (
          <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-xs">
            <div className="text-muted-foreground">Gốc tiếng Trung:</div>
            <div className="font-medium text-foreground">{cue.zh}</div>
            {cue.vi ? (
              <>
                <div className="pt-1.5 text-muted-foreground">Bản dịch hiện tại:</div>
                <div className="text-foreground">{cue.vi}</div>
              </>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            Đang tạo 3 phương án viết lại...
          </div>
        ) : error ? (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : (
          <div className="space-y-2">
            {options.map((opt) => (
              <div
                key={opt.style}
                className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 min-w-0">
                  <Badge variant="secondary" className="text-[11px]">
                    {STYLE_LABELS[opt.style]}
                  </Badge>
                  <p className="text-sm text-foreground">{opt.text}</p>
                </div>
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    onApply(opt.text);
                    onOpenChange(false);
                  }}
                >
                  Chọn
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
