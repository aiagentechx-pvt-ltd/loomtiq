import { trackingErrors, type LifeSpan, type LotInput } from '@loomtiq/contracts';
import { expiryOfNewLot, type LotInflow } from '../domain/lot-expiry';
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

/** A lot of one posting, with the facts its lines state. */
interface NamedLot {
  readonly itemId: string;
  readonly lot: LotInput;
}

/**
 * How a posting says its lots come in. For a receipt this is not yet a `LotInflow`: the business
 * date it states may lie after today at the branch, so it also says how to ask for that date.
 */
export type StatedInflow =
  | {
      readonly kind: 'receipt';
      readonly businessDate: string;
      readonly readToday: () => Promise<string>;
    }
  | Exclude<LotInflow, { readonly kind: 'receipt' }>;

type ItemLifeRules = ReadonlyMap<string, LifeRules>;

export function shelfLifeOf(lifeRules: ItemLifeRules, itemId: string): LifeSpan | null {
  return lifeRules.get(itemId)?.shelfLife ?? null;
}

/** Joins every fact of `STATED_LOT_FACTS`; what `lot` states wins. */
function withFactsOf(lot: LotInput, next: LotInput): LotInput {
  return {
    ...lot,
    originPartyId: lot.originPartyId ?? next.originPartyId,
    originLotCode: lot.originLotCode ?? next.originLotCode,
    manufactureDate: lot.manufactureDate ?? next.manufactureDate,
    expiryDate: lot.expiryDate ?? next.expiryDate,
    retestDate: lot.retestDate ?? next.retestDate,
  };
}

function isMadeAfterExpiry({ manufactureDate, expiryDate }: LotInput): boolean {
  return manufactureDate !== null && expiryDate !== null && manufactureDate > expiryDate;
}

/**
 * Each lot the lines name, once. A fact comes from the first line that states it, so the order of
 * the lines does not decide whether a stated date counts. The contract checks the two dates of one
 * line; dates that only contradict each other across lines are refused here.
 */
export function lotsNamedBy(
  lines: readonly { readonly itemId: string; readonly lot?: LotInput }[],
  linesField: string,
): NamedLot[] {
  const named = new Map<string, NamedLot>();
  for (const [index, { itemId, lot }] of lines.entries()) {
    if (lot === undefined) {
      continue;
    }
    const itemAndCode = `${itemId} ${lot.code}`;
    const earlier = named.get(itemAndCode);
    const joined = earlier === undefined ? lot : withFactsOf(earlier.lot, lot);
    if (isMadeAfterExpiry(joined)) {
      refuseWith(trackingErrors.lotMismatch, `${linesField}.${index}.lot`, lot.code);
    }
    named.set(itemAndCode, { itemId, lot: joined });
  }
  return [...named.values()];
}

/**
 * The date the shelf life of a receipt counts from: its business date, or the branch's date today
 * when that is earlier. A later business date would give the lot more life than it has. Today is
 * asked for only when the receipt would date a lot, which may turn out to exist already.
 */
export async function lotInflowOf(
  stated: StatedInflow,
  lots: readonly NamedLot[],
  lifeRules: ItemLifeRules,
): Promise<LotInflow> {
  if (stated.kind !== 'receipt') {
    return stated;
  }
  const { businessDate } = stated;
  const inflow = { kind: 'receipt', receiptDate: businessDate } as const;
  const isDatedByReceipt = (lot: NamedLot) =>
    lotToStore(lot, { lifeRules, inflow }).expirySource === 'from_receipt';
  if (!lots.some(isDatedByReceipt)) {
    return inflow;
  }
  const today = await stated.readToday();
  return { kind: 'receipt', receiptDate: today < businessDate ? today : businessDate };
}

/** The lot as it is stored when this posting makes it, with its expiry date worked out. */
export function lotToStore(
  { itemId, lot }: NamedLot,
  { lifeRules, inflow }: { readonly lifeRules: ItemLifeRules; readonly inflow: LotInflow },
): LotToStore {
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
      shelfLife: shelfLifeOf(lifeRules, itemId),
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
