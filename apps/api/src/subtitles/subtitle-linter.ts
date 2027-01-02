import type { LinterOptions, LintIssue, SubtitleCue } from './subtitle.types';

const DEFAULT_MAX_LINE_LENGTH = 42;
const DEFAULT_MAX_CPS = 20;
const HANZI_REGEX = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

export function lintSubtitles(
  cues: SubtitleCue[],
  options: LinterOptions = {},
): LintIssue[] {
  const maxLineLength = options.maxLineLength ?? DEFAULT_MAX_LINE_LENGTH;
  const maxCps = options.maxCps ?? DEFAULT_MAX_CPS;
  const issues: LintIssue[] = [];
  const activeCues = cues.filter((c) => !c.disabled);

  for (let index = 0; index < activeCues.length; index++) {
    const cue = activeCues[index];
    if (!cue) {
      continue;
    }

    const previousCue = index > 0 ? activeCues[index - 1] : undefined;
    if (previousCue && cue.startMs < previousCue.endMs) {
      issues.push({
        cueId: cue.id,
        code: 'TIMESTAMP_OVERLAP',
        severity: 'error',
        message: `Cue ${cue.id} overlaps previous cue ${previousCue.id} (${cue.startTime} < ${previousCue.endTime}).`,
        value: previousCue.endMs - cue.startMs,
        limit: 0,
      });
    }

    if (typeof cue.vi !== 'string') {
      continue;
    }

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
        message: `Line length ${longestLine} exceeds ${maxLineLength} characters.`,
        value: longestLine,
        limit: maxLineLength,
      });
    }

    const durationSeconds = (cue.endMs - cue.startMs) / 1000;
    const charCount = lines.map((line) => line.trim()).join('').length;
    if (durationSeconds > 0 && charCount > 0) {
      const cps = Number((charCount / durationSeconds).toFixed(2));
      if (cps > maxCps) {
        issues.push({
          cueId: cue.id,
          code: 'CPS_TOO_HIGH',
          severity: 'warning',
          message: `Reading speed ${cps} CPS exceeds ${maxCps} CPS.`,
          value: cps,
          limit: maxCps,
        });
      }
    }

    if (!options.allowHanzi && HANZI_REGEX.test(cue.vi)) {
      issues.push({
        cueId: cue.id,
        code: 'UNTRANSLATED_HANZI',
        severity: 'error',
        message: `Cue ${cue.id} still contains untranslated Hanzi characters.`,
      });
    }
  }

  return issues;
}
