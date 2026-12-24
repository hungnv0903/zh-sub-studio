'use client';

import { memo, useEffect, useRef } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { LintIssue, SubtitleCue } from '@/lib/types';

interface SubtitleRowProps {
  cue: SubtitleCue;
  issues: LintIssue[];
  onChangeVi: (cueId: number, value: string) => void;
  onRequestRewrite: (cue: SubtitleCue) => void;
}

const RULE_SHORT_LABELS: Record<LintIssue['code'], string> = {
  LINE_TOO_LONG: '>42kt',
  CPS_TOO_HIGH: 'CPS',
  TIMESTAMP_OVERLAP: 'Chồng',
  UNTRANSLATED_HANZI: 'Hán',
};

export const SubtitleRow = memo(function SubtitleRow({
  cue,
  issues,
  onChangeVi,
  onRequestRewrite,
}: SubtitleRowProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = issues.some((i) => i.severity === 'warning');

  const viValue = cue.vi ?? '';

  // Auto-grow textarea height so long wrapped Vietnamese lines are never clipped
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(36, el.scrollHeight)}px`;
  }, [viValue]);

  const rowHighlight = hasError
    ? 'bg-destructive/5 border-l-2 border-l-destructive'
    : hasWarning
      ? 'bg-amber-500/5 border-l-2 border-l-amber-500'
      : 'border-l-2 border-l-transparent';

  return (
    <div
      className={`subtitle-row-cv grid grid-cols-1 gap-2 border-b px-3 py-2.5 text-sm transition-colors hover:bg-muted/30 md:grid-cols-[120px_minmax(0,1fr)_minmax(0,1.25fr)_110px] ${rowHighlight}`}
    >
      <div className="flex flex-row items-center justify-between gap-1 font-mono text-[11px] text-muted-foreground md:flex-col md:items-start md:justify-start">
        <span className="font-semibold text-foreground">#{cue.id}</span>
        <span>{cue.startTime}</span>
        <span>{cue.endTime}</span>
      </div>

      <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-muted-foreground">
        {cue.zh}
      </div>

      <div className="space-y-1.5">
        <textarea
          ref={textareaRef}
          rows={1}
          value={viValue}
          placeholder="Chưa có bản dịch..."
          onChange={(e) => onChangeVi(cue.id, e.target.value)}
          className="w-full resize-none overflow-hidden rounded-md border border-input bg-background px-2.5 py-1.5 text-[13px] leading-relaxed outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        {issues.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {issues.map((issue, idx) => (
              <Tooltip key={`${issue.code}-${idx}`}>
                <TooltipTrigger
                  render={
                    <Badge
                      variant={issue.severity === 'error' ? 'destructive' : 'outline'}
                      className={
                        issue.severity === 'warning'
                          ? 'border-amber-500/50 text-amber-700 dark:text-amber-400 text-[10px] h-5'
                          : 'text-[10px] h-5'
                      }
                    />
                  }
                >
                  <AlertTriangle className="size-2.5" />
                  {RULE_SHORT_LABELS[issue.code]}
                </TooltipTrigger>
                <TooltipContent>{issue.message}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex items-start justify-end md:justify-center">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => onRequestRewrite(cue)}
        >
          <Sparkles className="size-3" />
          Viết lại
        </Button>
      </div>
    </div>
  );
});
