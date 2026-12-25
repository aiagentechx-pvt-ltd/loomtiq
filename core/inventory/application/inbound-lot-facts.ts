import { trackingErrors, type LotInput } from '@loomtiq/contracts';
import { expiryOfNewLot } from '../domain/lot-expiry';
import type { LotToStore, StoredLot } from '../infra/lot-repository';
import type { LifeRules } from '../infra/tracking-policy-repository';
import { refuseWith } from './line-support';

const STATED_LOT_FACTS = [
  'originPartyId',
  'originLotCode',
  'manufactureDate',
  'expiryDate',
  'retestDate',
] as const;

type StatedLotFact = (typeof STATED_LOT_FACTS)[number];

/**
 * How lots come into stock, which decides what a missing expiry date means (ADR-0038 D2).
 * Only a receipt may count the shelf life from its own date: opening stock is older than the
 * day it is entered, and a produced lot is dated by its manufacture.
 */
export type LotInflow =
  | { readonly kind: 'receipt'; readonly receiptDate: string }
  | { readonly kind: 'opening_balance' }
  | { readonly kind: 'production' };

/** The lot as it is stored when this line makes it, with its expiry date worked out. */
export function lotToStore(line: {
  itemId: string;
  lot: LotInput;
  lifeRules: LifeRules | undefined;
  inflow: LotInflow;
}): LotToStore {
  const { itemId, lot, lifeRules, inflow } = line;
  return {
    itemId,
    code: lot.code,
    originPartyId: lot.originPartyId,
    originLotCode: lot.originLotCode,
    manufactureDate: lot.manufactureDate,
    retestDate: lot.retestDate,
    ...expiryOfNewLot({
      stated: lot.expiryDate,
      manufactureDate: lot.manufactureDate,
      receiptDate: inflow.kind === 'receipt' ? inflow.receiptDate : null,
      shelfLife: lifeRules?.shelfLife ?? null,
    }),
  };
}

/**
 * Whether the line's lot must have an expiry date. Opening stock with a shelf life must, whatever
 * the policy asks: without one nobody would know that it is running out.
 */
export function needsExpiryDate(line: {
  expiryRequired: boolean;
  lifeRules: LifeRules | undefined;
  inflow: LotInflow;
}): boolean {
  const hasShelfLife = (line.lifeRules?.shelfLife ?? null) !== null;
  return line.expiryRequired || (line.inflow.kind === 'opening_balance' && hasShelfLife);
}

/** Refuses a line that states a fact other than the one stored on its lot. A fact left out is not compared. */
export function refuseDifferentFacts(field: string, stated: LotInput, stored: StoredLot): void {
  for (const fact of STATED_LOT_FACTS) {
    const statedValue = stated[fact];
    if (statedValue === null || statedValue === storedFact(stored, fact)) {
      continue;
    }
    refuseWith(trackingErrors.lotMismatch, `${field}.${fact}`, statedValue);
  }
}

function storedFact(stored: StoredLot, fact: StatedLotFact): string | null {
  return stored[fact];
}
