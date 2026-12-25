import { shelfLifeErrors } from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** A receipt line whose lot has too little life left. */
export interface ShortLifeLine {
  readonly lineId: string;
  readonly lineNumber: number;
  readonly item: { readonly code: string };
  /** Null when the refusal does not name them; `reason` then says what is wrong. */
  readonly lot: { readonly code: string; readonly expiryDate: string } | null;
  readonly reason: string;
}

export interface ShortLifeRefusal {
  readonly lines: readonly ShortLifeLine[];
  /** False when the tenant refuses short life, so no confirmation helps (ADR-0038 D4). */
  readonly mayConfirm: boolean;
  /** The lines accepted before this refusal: the server names one line at a time. */
  readonly acceptedLineIds: readonly string[];
}

const REFUSED_FIELD = /^lines\.(?<index>\d+)\.(?<part>shortLifeConfirmed|lot\.expiryDate)$/;

/**
 * The refusal carries the lot and its date only as text: inventory's `checkLifeAtReceipt` writes them
 * at the end, such as `… (L-9, 2026-12-30, 5 days left)`.
 */
const LOT_AND_DATE = /\((?<code>.+), (?<expiryDate>\d{4}-\d{2}-\d{2}), -?\d+ days left\)$/;

function lotNamedIn(message: string): ShortLifeLine['lot'] {
  const named = message.match(LOT_AND_DATE)?.groups;
  return named?.['code'] && named['expiryDate']
    ? { code: named['code'], expiryDate: named['expiryDate'] }
    : null;
}

/** The lines a confirm was refused for because of short life; null for any other refusal. */
export function shortLifeRefusalOf(
  failure: WriteFailureBody,
  draftLines: readonly Pick<ShortLifeLine, 'lineId' | 'lineNumber' | 'item'>[],
  acceptedLineIds: readonly string[],
): ShortLifeRefusal | null {
  if (failure.code !== shelfLifeErrors.receiptLifeTooShort.code) return null;
  const refused = (failure.fields ?? []).flatMap(({ field, message }) => {
    const named = field.match(REFUSED_FIELD)?.groups;
    const line = draftLines.find((row) => row.lineNumber === Number(named?.['index']) + 1);
    if (!named || !line) return [];
    const { lineId, lineNumber, item } = line;
    return [
      {
        mayConfirm: named['part'] === 'shortLifeConfirmed',
        line: { lineId, lineNumber, item, lot: lotNamedIn(message), reason: message },
      },
    ];
  });
  if (refused.length === 0) return null;
  return {
    lines: refused.map(({ line }) => line),
    mayConfirm: refused.every(({ mayConfirm }) => mayConfirm),
    acceptedLineIds,
  };
}
