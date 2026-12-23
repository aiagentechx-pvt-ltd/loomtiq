import type { SelectOption } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

export type DispositionReasonCode = 'quality_fail' | 'quality_reject';

const reasonLabelKeys = {
  quality_fail: 'quality.reason.quality_fail',
  quality_reject: 'quality.reason.quality_reject',
} as const satisfies Record<DispositionReasonCode, MessageKey>;

/** A select value is a reason code, or '' while none is chosen. */
export function reasonChoiceOf(value: string): DispositionReasonCode | '' {
  return value === 'quality_fail' || value === 'quality_reject' ? value : '';
}

/** One row of the reason select. */
export function dispositionReasonOption(
  t: (key: MessageKey) => string,
  code: DispositionReasonCode,
): SelectOption<DispositionReasonCode> {
  return { value: code, label: t(reasonLabelKeys[code]) };
}

/** The catalogue label of a stored reason code, or the code when the catalogue no longer lists it. */
export function reasonCodeLabel(t: (key: MessageKey) => string, code: string): string {
  const choice = reasonChoiceOf(code);
  return choice === '' ? code : t(reasonLabelKeys[choice]);
}
