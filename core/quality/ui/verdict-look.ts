import type { Score } from '@loomtiq/contracts';
import type { StatusChipProps } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

/** Every verdict has a word and a shape, so colour is never the only cue. */
export const verdictLook: Record<
  Score['verdict'],
  { key: MessageKey; tone: StatusChipProps['tone']; shape: StatusChipProps['shape'] }
> = {
  pass: { key: 'inspection.capture.verdict.pass', tone: 'success', shape: 'circle' },
  within_tolerance: {
    key: 'inspection.capture.verdict.within_tolerance',
    tone: 'warning',
    shape: 'triangle',
  },
  fail: { key: 'inspection.capture.verdict.fail', tone: 'error', shape: 'octagon' },
};
