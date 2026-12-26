import { ExactDecimal, parseDecimal, plainString, type ExactDecimalValue } from '@loomtiq/decimal';

/** One thing that happened to an expected receipt line. All quantities are in the line's unit. */
export type LineProgressEvent =
  | { readonly kind: 'part'; readonly counted: string; readonly keptOpen: string }
  | { readonly kind: 'closing'; readonly quantity: string };

interface LineProgress {
  readonly declared: string;
  /** What arrived, damaged goods included: they are not still expected. */
  readonly received: string;
  /** The shortages that will not come. */
  readonly closed: string;
  readonly stillExpected: string;
}

interface Totals {
  readonly received: ExactDecimalValue;
  readonly closed: ExactDecimalValue;
}

const zero = new ExactDecimal(0);

function stillExpectedOf(declared: ExactDecimalValue, totals: Totals): ExactDecimalValue {
  return ExactDecimal.max(zero, declared.minus(totals.received).minus(totals.closed));
}

function applyEvent(declared: ExactDecimalValue, totals: Totals, event: LineProgressEvent): Totals {
  const stillExpected = stillExpectedOf(declared, totals);
  if (event.kind === 'closing') {
    const closing = ExactDecimal.min(parseDecimal(event.quantity), stillExpected);
    return { ...totals, closed: totals.closed.plus(closing) };
  }
  const counted = parseDecimal(event.counted);
  const shortage = ExactDecimal.max(zero, stillExpected.minus(counted));
  const keptOpen = ExactDecimal.min(parseDecimal(event.keptOpen), shortage);
  return {
    received: totals.received.plus(counted),
    closed: totals.closed.plus(shortage.minus(keptOpen)),
  };
}

/**
 * Folds the parts and closings of one expected receipt line into what is still expected (ADR-0025,
 * amendment of 25 Dec 2026, R3). The confirm, the closing of a rest and a rebuild all call it. The
 * shortage of a part that is not kept open is closed. `events` are oldest first.
 */
export function foldLineProgress(
  declared: string,
  events: readonly LineProgressEvent[],
): LineProgress {
  const declaredQuantity = parseDecimal(declared);
  const totals = events.reduce<Totals>(
    (reached, event) => applyEvent(declaredQuantity, reached, event),
    { received: zero, closed: zero },
  );
  return {
    declared: plainString(declaredQuantity),
    received: plainString(totals.received),
    closed: plainString(totals.closed),
    stillExpected: plainString(stillExpectedOf(declaredQuantity, totals)),
  };
}
