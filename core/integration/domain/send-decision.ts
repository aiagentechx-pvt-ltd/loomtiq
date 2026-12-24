import type { DeliveryStatus, ErrorClass, OutboundRecord } from '@loomtiq/contracts';
import { checkRecordDecimals, type UnitDecimalsProblem } from './unit-decimals';

/** A delivery whose turn has come. */
type DueDelivery = {
  readonly documentCode: string | null;
  readonly errorClass: ErrorClass | null;
  /** Where the last send went. Null before the first one. */
  readonly sandbox: boolean | null;
  readonly unitMappingsVersion: number | null;
} & DueRecord;

/** What it sends, or why that could not be built. */
export type DueRecord =
  { readonly record: OutboundRecord } | { readonly record: null; readonly noRecordReason: string };

/** The final delivery of the movement that a reversal undoes. */
export interface OriginalDelivery {
  readonly status: DeliveryStatus;
  readonly sandbox: boolean | null;
}

export interface SendingRules {
  /** The connection's sandbox switch. */
  readonly sandbox: boolean;
  /** The adapter can undo a document it sent. */
  readonly reverses: boolean;
  /** The mapping set in force, and the decimals it gives each unit. */
  readonly unitMappingsVersion: number;
  readonly decimalsOfUnit: ReadonlyMap<string, number>;
}

type SendDecision =
  /** The external system never had the original, so there is nothing to undo. */
  | { readonly kind: 'skip' }
  /** It cannot be sent as it is. A person reads the reason. */
  | { readonly kind: 'stop'; readonly reason: string; readonly sandbox: boolean }
  /** The last send may have arrived, and a send of today would differ from it. */
  | { readonly kind: 'look_up' }
  | { readonly kind: 'send'; readonly sandbox: boolean };

const REAL_ORIGINAL =
  'It reverses a document that is in the real system, and the connection is in the sandbox. Switch the sandbox off, then retry.';
const CANNOT_REVERSE =
  'The external system cannot reverse a document from here. Reverse it there, then mark this one posted.';

/** Names the document, the line, the quantity and the limit, so a person can find it. */
function decimalsReason(documentCode: string | null, problem: UnitDecimalsProblem): string {
  const { lineNumber, quantity, allowedDecimals } = problem;
  const line = documentCode === null ? `Line ${lineNumber}` : `${documentCode}, line ${lineNumber}`;
  const amount = `${quantity.value} ${quantity.unit}`;
  return allowedDecimals === null
    ? `${line}: ${amount} cannot be sent, because unit ${quantity.unit} is not mapped.`
    : `${line}: ${amount} has more decimals than the ${allowedDecimals} the external system takes.`;
}

function whyReversalStops(original: OriginalDelivery, rules: SendingRules): string | null {
  if (!rules.reverses) {
    return CANNOT_REVERSE;
  }
  return rules.sandbox && original.sandbox === false ? REAL_ORIGINAL : null;
}

/** Whether it can be sent as things are now, whatever came of an earlier send. */
function decideSendNow(
  due: DueDelivery,
  original: OriginalDelivery | null,
  rules: SendingRules,
): Extract<SendDecision, { kind: 'stop' | 'send' }> {
  // The real system never had an original that went to the sandbox.
  const sandbox = rules.sandbox || original?.sandbox === true;
  const reversalStops = original && whyReversalStops(original, rules);
  if (reversalStops) {
    return { kind: 'stop', reason: reversalStops, sandbox };
  }
  if (due.record === null) {
    return { kind: 'stop', reason: due.noRecordReason, sandbox };
  }
  const problems = checkRecordDecimals(due.record, rules.decimalsOfUnit);
  if (problems.length > 0) {
    const reasons = problems.map((problem) => decimalsReason(due.documentCode, problem));
    return { kind: 'stop', reason: reasons.join(' '), sandbox };
  }
  return { kind: 'send', sandbox };
}

/**
 * What to do with a delivery before the adapter is called. The original is null when it reverses
 * nothing. After a send with an unknown outcome, it goes out again only as it went the last time.
 * When anything about it would differ, it is looked up first.
 */
export function decideSend(
  due: DueDelivery,
  original: OriginalDelivery | null,
  rules: SendingRules,
): SendDecision {
  if (original?.status === 'ignored' || original?.status === 'skipped') {
    return { kind: 'skip' };
  }
  const decision = decideSendNow(due, original, rules);
  const asLastTime =
    decision.kind === 'send' &&
    decision.sandbox === due.sandbox &&
    rules.unitMappingsVersion === due.unitMappingsVersion;
  return due.errorClass === 'unknown_outcome' && !asLastTime ? { kind: 'look_up' } : decision;
}
