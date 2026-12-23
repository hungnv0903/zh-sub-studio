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
import type { ByokKeys } from '@/lib/byok-storage';

interface ByokDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  keys: ByokKeys;
  onSave: (nextKeys: ByokKeys) => void;
}

export function ByokDialog({
  open,
  onOpenChange,
  keys,
  onSave,
}: ByokDialogProps) {
  const [geminiDraft, setGeminiDraft] = useState(keys.geminiApiKey);
  const [groqDraft, setGroqDraft] = useState(keys.groqApiKey);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSave({
      geminiApiKey: geminiDraft.trim(),
      groqApiKey: groqDraft.trim(),
    });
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
            Khóa chỉ lưu cục bộ trên trình duyệt (`localStorage`) và gửi qua header{' '}
            <code>x-gemini-api-key</code> / <code>x-groq-api-key</code>. Backend không lưu khóa vào MongoDB hay Redis.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="byok-gemini-input"
              className="text-xs font-medium text-muted-foreground"
            >
              Google AI Studio API Key (Dịch, Glossary, Rewrite)
            </label>
            <Input
              id="byok-gemini-input"
              type="password"
              autoComplete="off"
              placeholder="AIza..."
              value={geminiDraft}
              onChange={(e) => setGeminiDraft(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="byok-groq-input"
              className="text-xs font-medium text-muted-foreground"
            >
              Groq API Key (Whisper ASR tách sub từ video)
            </label>
            <Input
              id="byok-groq-input"
              type="password"
              autoComplete="off"
              placeholder="gsk_..."
              value={groqDraft}
              onChange={(e) => setGroqDraft(e.target.value)}
            />
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setGeminiDraft('');
                setGroqDraft('');
                onSave({ geminiApiKey: '', groqApiKey: '' });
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
