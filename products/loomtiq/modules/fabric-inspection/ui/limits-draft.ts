import { compareDecimal } from '@loomtiq/decimal';
import { limitsByCodeSchema, type StandardLimits, type TenantLimits } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';

/** The limits of the four-point method, in the order the screen shows them. */
export const limitCodes = ['unit_pass', 'unit_tolerance', 'lot_average'] as const;
export type LimitCode = (typeof limitCodes)[number];

export const limitLabels = {
  unit_pass: 'inspection.limits.unit_pass',
  unit_tolerance: 'inspection.limits.unit_tolerance',
  lot_average: 'inspection.limits.lot_average',
} as const satisfies Record<LimitCode, MessageKey>;

/** What the person typed for each limit. Empty stands for the pack's value. */
export type LimitsDraft = Readonly<Record<LimitCode, string>>;
export type LimitProblems = Partial<Record<LimitCode, MessageKey>>;

const LIMIT_FIELD = /^limits\.(.+)$/;

/** A decimal above zero. The format comes first: text that is no decimal cannot be compared. */
const isLimit = (text: string) =>
  limitsByCodeSchema.valueType.safeParse(text).success && compareDecimal(text, '0') > 0;

export function draftOf(current: TenantLimits | null): LimitsDraft {
  return {
    unit_pass: current?.limits['unit_pass'] ?? '',
    unit_tolerance: current?.limits['unit_tolerance'] ?? '',
    lot_average: current?.limits['lot_average'] ?? '',
  };
}

/** The limits to send: the ones typed. */
export function typedLimits(draft: LimitsDraft): Record<string, string> {
  return Object.fromEntries(
    limitCodes
      .map((limitCode) => [limitCode, draft[limitCode].trim()] as const)
      .filter(([, limit]) => limit !== ''),
  );
}

/** What to correct before sending. The server checks the same and more. */
export function problemsOf(
  draft: LimitsDraft,
  packLimits: StandardLimits['packLimits'],
): LimitProblems {
  const typed = typedLimits(draft);
  const unreadable = Object.keys(typed).filter((limitCode) => !isLimit(typed[limitCode] ?? ''));
  if (unreadable.length > 0) {
    return Object.fromEntries(
      unreadable.map((limitCode) => [limitCode, 'inspection.limits.error.number']),
    );
  }
  const { unit_pass: pass, unit_tolerance: tolerance } = { ...packLimits, ...typed };
  if (pass === undefined || tolerance === undefined || compareDecimal(pass, tolerance) < 0) {
    return {};
  }
  // The pack's own limits always rise, so a typed limit is wrong: pass if typed, else tolerance.
  return typed['unit_pass'] === undefined
    ? { unit_tolerance: 'inspection.limits.error.toleranceTooLow' }
    : { unit_pass: 'inspection.limits.error.passTooHigh' };
}

/** The limits the server refused, by the field each was sent in. */
export function refusedLimits(fields: readonly { field: string }[]): LimitProblems {
  const refused = fields.map(({ field }) => LIMIT_FIELD.exec(field)?.[1]);
  return Object.fromEntries(
    limitCodes
      .filter((limitCode) => refused.includes(limitCode))
      .map((limitCode) => [limitCode, 'inspection.limits.error.refused']),
  );
}
