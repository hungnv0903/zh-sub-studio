'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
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

interface ByokDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiKey: string;
  onSave: (nextKey: string) => void;
}

export function ByokDialog({
  open,
  onOpenChange,
  apiKey,
  onSave,
}: ByokDialogProps) {
  const [draft, setDraft] = useState(apiKey);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSave(draft.trim());
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4" />
            Cấu hình API Key cá nhân (BYOK)
          </DialogTitle>
          <DialogDescription>
            Khóa Gemini API chỉ lưu trên trình duyệt của bạn (`localStorage`) và gửi qua header{' '}
            <code>x-gemini-api-key</code> khi gọi AI. Backend không lưu khóa vào cơ sở dữ liệu.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="byok-key-input" className="text-xs font-medium text-muted-foreground">
              Google AI Studio API Key
            </label>
            <Input
              id="byok-key-input"
              type="password"
              autoComplete="off"
              placeholder="AIza..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft('');
                onSave('');
                onOpenChange(false);
              }}
            >
              Xóa khóa
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Hủy
              </Button>
              <Button type="submit">Lưu khóa</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
