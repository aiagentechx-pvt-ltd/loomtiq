import type {
  ClearStandardLimitsInput,
  SetStandardLimitsInput,
  StandardLimits,
} from '@loomtiq/contracts';
import type { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence, WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import { refusedLimits, type LimitProblems } from './limits-draft';

/** A save or a clear, kept whole so that a retry sends the same one. */
export type LimitsChange =
  | { kind: 'save'; command: SetStandardLimitsInput }
  | { kind: 'clear'; command: ClearStandardLimitsInput };

export interface ChangeFailure {
  /** For the whole change; null when each reason is at its field. */
  words: string | null;
  fields: LimitProblems;
  /** Why the start date was refused, in the server's words. */
  dateWords?: string;
  /** The limits on screen are old: the change would be refused again until they are read again. */
  isStale?: boolean;
}

type Messages = ReturnType<typeof useMessages>;

interface RefusedChange {
  refusal: WriteFailureBody;
  change: LimitsChange;
  /** The limits on screen when the change was sent. */
  limits: StandardLimits;
}

const isAbout = (refusal: WriteFailureBody, refusedField: string) =>
  refusal.fields?.some(({ field }) => field === refusedField) ?? false;

/**
 * The server checks the dates before the version, so limits that changed since they were read can
 * also come back as a refused date. That is so for an end, which nobody types here, and for a start
 * that fits the limits on screen.
 */
function isFromOldLimits({ refusal, change, limits }: RefusedChange): boolean {
  if (refusal.code === WriteErrorCode.conflict || refusal.code === WriteErrorCode.notFound) {
    return true;
  }
  if (change.kind === 'clear') {
    return isAbout(refusal, 'endsOn');
  }
  const { asOf, current } = limits;
  const startFits = (change.command.validFrom ?? asOf) >= asOf && !current?.validTo;
  return isAbout(refusal, 'validFrom') && startFits;
}

export function staleFailure(t: Messages): ChangeFailure {
  return { words: t('inspection.limits.error.stale'), fields: {}, isStale: true };
}

/** What to tell the person about a change the server refused, and where. */
export function failureOf(refused: RefusedChange, t: Messages): ChangeFailure {
  if (isFromOldLimits(refused)) {
    return staleFailure(t);
  }
  const { refusal } = refused;
  const fields = refusedLimits(refusal.fields ?? []);
  const dateWords = refusal.fields?.find(({ field }) => field === 'validFrom')?.message;
  const isAtFields = dateWords !== undefined || Object.keys(fields).length > 0;
  return { words: isAtFields ? null : refusalSentence(refusal), fields, dateWords };
}
