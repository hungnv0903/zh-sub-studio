import type { LintIssue, SubtitleCue } from './types';

const DEFAULT_MAX_LINE_LENGTH = 42;
const DEFAULT_MAX_CPS = 20;
const HANZI_REGEX = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

export function lintSubtitlesClient(
  cues: SubtitleCue[],
  maxLineLength: number = DEFAULT_MAX_LINE_LENGTH,
  maxCps: number = DEFAULT_MAX_CPS,
  allowHanzi: boolean = false,
): LintIssue[] {
  const issues: LintIssue[] = [];
  const activeCues = cues.filter((c) => !c.disabled);

  for (let i = 0; i < activeCues.length; i++) {
    const cue = activeCues[i];
    if (!cue) continue;

    const prev = i > 0 ? activeCues[i - 1] : undefined;
    if (prev && cue.startMs < prev.endMs) {
      issues.push({
        cueId: cue.id,
        code: 'TIMESTAMP_OVERLAP',
        severity: 'error',
        message: `Chồng thời gian với dòng #${prev.id}`,
        value: prev.endMs - cue.startMs,
        limit: 0,
      });
    }

    if (cue.vi === undefined) continue;

    const lines = cue.vi.replace(/\r\n/g, '\n').split('\n');
    const longestLine = lines.reduce(
      (max, line) => Math.max(max, line.trim().length),
      0,
    );
    if (longestLine > maxLineLength) {
      issues.push({
        cueId: cue.id,
        code: 'LINE_TOO_LONG',
        severity: 'warning',
        message: `Dòng dài ${longestLine}/${maxLineLength} ký tự`,
        value: longestLine,
        limit: maxLineLength,
      });
    }

    const durationSec = (cue.endMs - cue.startMs) / 1000;
    const charCount = lines.map((line) => line.trim()).join('').length;
    if (durationSec > 0 && charCount > 0) {
      const cps = Number((charCount / durationSec).toFixed(1));
      if (cps > maxCps) {
        issues.push({
          cueId: cue.id,
          code: 'CPS_TOO_HIGH',
          severity: 'warning',
          message: `Tốc độ đọc ${cps} CPS (>${maxCps})`,
          value: cps,
          limit: maxCps,
        });
      }
    }

    if (!allowHanzi && HANZI_REGEX.test(cue.vi)) {
      issues.push({
        cueId: cue.id,
        code: 'UNTRANSLATED_HANZI',
        severity: 'error',
        message: 'Còn sót chữ Hán chưa dịch',
      });
    }
  }

  return issues;
}

export function groupIssuesByCueId(issues: LintIssue[]): Map<number, LintIssue[]> {
  const map = new Map<number, LintIssue[]>();
  for (const issue of issues) {
    const existing = map.get(issue.cueId);
    if (existing) {
      existing.push(issue);
    } else {
      map.set(issue.cueId, [issue]);
    }
  }
  return map;
}
