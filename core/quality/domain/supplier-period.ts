import { addDecimal } from '@loomtiq/decimal';
import type { DispositionPostedEvent, LotResultRecordedEvent } from '@loomtiq/contracts';

/** Which row of the supplier figures a lot belongs to. */
export interface SupplierPeriodKey {
  readonly branchId: string;
  readonly supplierId: string;
  readonly itemClass: string | null;
  /** The first day of the month. */
  readonly month: string;
  readonly headlineMeasureCode: string | null;
}

/** What a row adds up. */
export interface SupplierPeriodFigures {
  readonly lotsInspected: number;
  readonly lotsRejected: number;
  readonly lotsDecided: number;
  readonly lotsPassedFirstTime: number;
  readonly lotsScored: number;
  /** A decimal string. */
  readonly scoreTotal: string;
}

export interface SupplierPeriodChange {
  readonly key: SupplierPeriodKey;
  /** What the event adds to the row. */
  readonly added: SupplierPeriodFigures;
}

export const NO_FIGURES: SupplierPeriodFigures = {
  lotsInspected: 0,
  lotsRejected: 0,
  lotsDecided: 0,
  lotsPassedFirstTime: 0,
  lotsScored: 0,
  scoreTotal: '0',
};

export function sumOfFigures(
  left: SupplierPeriodFigures,
  right: SupplierPeriodFigures,
): SupplierPeriodFigures {
  return {
    lotsInspected: left.lotsInspected + right.lotsInspected,
    lotsRejected: left.lotsRejected + right.lotsRejected,
    lotsDecided: left.lotsDecided + right.lotsDecided,
    lotsPassedFirstTime: left.lotsPassedFirstTime + right.lotsPassedFirstTime,
    lotsScored: left.lotsScored + right.lotsScored,
    scoreTotal: addDecimal(left.scoreTotal, right.scoreTotal),
  };
}

type LotEvent = LotResultRecordedEvent | DispositionPostedEvent;

/** The row of the lot, or null for one that is not an incoming lot of a supplier, or that counted before. */
function keyOf(event: LotEvent, headlineMeasureCode: string | null): SupplierPeriodKey | null {
  if (event.requestKind !== 'incoming' || event.supplierId === null || event.isReinspection) {
    return null;
  }
  return {
    branchId: event.branchId,
    supplierId: event.supplierId,
    itemClass: event.itemClass,
    month: `${event.businessDate.slice(0, 7)}-01`,
    headlineMeasureCode,
  };
}

/** A further round counts no second lot. */
const isFirstRound = ({ requestId, firstRequestId }: LotEvent) => requestId === firstRequestId;

/** Null when the result changes no figure: a further round counts no second lot. */
export function changeOfResult(event: LotResultRecordedEvent): SupplierPeriodChange | null {
  const key = keyOf(event, event.headline?.code ?? null);
  if (key === null || !isFirstRound(event)) {
    return null;
  }
  const scored = event.headline === null ? {} : { lotsScored: 1, scoreTotal: event.headline.value };
  return { key, added: { ...NO_FIGURES, lotsInspected: 1, ...scored } };
}

/**
 * What a decision adds to the row of its lot, which its first result chose. Null when it changes no
 * figure. A lot that was never judged counts only when it was rejected: a release without an
 * inspection says nothing about the supplier. A lot whose result has no event was judged before
 * events were kept, and counts nowhere: its rejection alone would make the supplier look worse.
 */
export function changeOfDecision(
  event: DispositionPostedEvent,
  firstResult: LotResultRecordedEvent | undefined,
): SupplierPeriodChange | null {
  const rejected = event.action === 'reject' ? 1 : 0;
  const decidedFirst = isFirstRound(event) ? 1 : 0;
  if (rejected + decidedFirst === 0) {
    return null;
  }
  if (firstResult === undefined) {
    const key = rejected && !event.hasLotResult ? keyOf(event, null) : null;
    return (
      key && {
        key,
        added: { ...NO_FIGURES, lotsInspected: 1, lotsRejected: 1, lotsDecided: decidedFirst },
      }
    );
  }
  const key = keyOf(firstResult, firstResult.headline?.code ?? null);
  return (
    key && {
      key,
      added: {
        ...NO_FIGURES,
        lotsRejected: rejected,
        lotsDecided: decidedFirst,
        lotsPassedFirstTime: decidedFirst && event.action === 'release' ? 1 : 0,
      },
    }
  );
}
