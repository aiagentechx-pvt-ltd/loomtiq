import type { Score } from '@loomtiq/contracts';
import type { StatusChipProps } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

type Verdict = Score['verdict'];

/** Every verdict has a word and a shape, so colour is never the only cue. */
export const verdictLook = {
  pass: {
    key: 'inspection.capture.verdict.pass',
    tone: 'success',
    shape: 'circle',
    meterTone: 'teal',
  },
  within_tolerance: {
    key: 'inspection.capture.verdict.within_tolerance',
    tone: 'warning',
    shape: 'triangle',
    meterTone: 'amber',
  },
  fail: {
    key: 'inspection.capture.verdict.fail',
    tone: 'error',
    shape: 'octagon',
    meterTone: 'rose',
  },
} as const satisfies Record<
  Verdict,
  {
    key: MessageKey;
    tone: StatusChipProps['tone'];
    shape: StatusChipProps['shape'];
    meterTone: 'teal' | 'amber' | 'rose';
  }
>;

/** The band's grade as the standard writes it on a label: capital letters. */
export function gradeText(grade: string): string {
  return grade.toUpperCase();
}
