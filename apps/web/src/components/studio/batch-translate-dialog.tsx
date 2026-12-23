'use client';

import { useState } from 'react';
import { Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { ProjectSummary } from '@/lib/types';

interface BatchTranslateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectSummary[];
  onQueueBatch: (projectIds: string[]) => Promise<void>;
}

export function BatchTranslateDialog({
  open,
  onOpenChange,
  projects,
  onQueueBatch,
}: BatchTranslateDialogProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () =>
      new Set(
        projects
          .filter((p) => p.status === 'draft' || p.status === 'failed')
          .map((p) => p._id),
      ),
  );
  const [submitting, setSubmitting] = useState(false);

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSubmit = async () => {
    if (selectedIds.size === 0) return;
    setSubmitting(true);
    try {
      await onQueueBatch(Array.from(selectedIds));
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="size-4" />
            Dịch hàng loạt (Batch Queue)
          </DialogTitle>
          <DialogDescription>
            Chọn nhiều tập phim để xếp hàng BullMQ dịch nối tiếp từng tập an toàn với gói Free.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {projects.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Chưa có tập phim nào trong danh sách.
            </p>
          ) : (
            projects.map((project) => {
              const checked = selectedIds.has(project._id);
              return (
                <label
                  key={project._id}
                  className="flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 hover:bg-muted/50"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(project._id)}
                      className="size-4 accent-primary"
                    />
                    <span className="truncate text-sm font-medium">{project.title}</span>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-[11px]">
                    {project.status}
                  </Badge>
                </label>
              );
            })
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Hủy
          </Button>
          <Button
            type="button"
            disabled={submitting || selectedIds.size === 0}
            onClick={handleSubmit}
          >
            {submitting
              ? 'Đang xếp hàng...'
              : `Xếp hàng ${selectedIds.size} tập`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
