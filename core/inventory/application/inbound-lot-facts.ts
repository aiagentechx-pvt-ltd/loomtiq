import { trackingErrors, type LifeSpan, type LotInput } from '@loomtiq/contracts';
import { expiryOfNewLot, type LotInflow } from '../domain/lot-expiry';
import type { LotToStore, StoredLot } from '../infra/lot-repository';
import { refuseWith } from './line-support';

const STATED_LOT_FACTS = [
  'originPartyId',
  'originLotCode',
  'manufactureDate',
  'expiryDate',
  'retestDate',
] as const;

type StatedLotFact = (typeof STATED_LOT_FACTS)[number];

/** The lot as it is stored when this line makes it, with its expiry date worked out. */
export function lotToStore(line: {
  itemId: string;
  lot: LotInput;
  shelfLife: LifeSpan | null;
  inflow: LotInflow;
}): LotToStore {
  const { itemId, lot, shelfLife, inflow } = line;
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
      shelfLife,
    }),
  };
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
