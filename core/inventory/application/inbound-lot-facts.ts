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

/** A receipt, opening or produced line, as far as lot resolution needs to see it. */
export interface InboundLotLine {
  readonly itemId: string;
  readonly lot?: LotInput;
}

/** A lot of one posting, with the facts its lines state. */
interface NamedLot {
  readonly itemId: string;
  readonly lot: LotInput;
}

/** Asks for the branch's date today. Each call is a statement, so ask only when a lot needs it. */
export type ReadToday = () => Promise<string>;

/** The lots of a posting as they are stored, by item and then by code. */
export type StoredLots = ReadonlyMap<string, ReadonlyMap<string, StoredLot>>;

export function requireStored(stored: StoredLots, itemId: string, code: string): StoredLot {
  const found = stored.get(itemId)?.get(code);
  if (!found) {
    throw new Error(`Lot ${code} for item ${itemId} was not returned.`);
  }
  return found;
}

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
export function lotsNamedBy(lines: readonly InboundLotLine[], linesField: string): NamedLot[] {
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
  stated: LotInflow,
  posting: {
    readonly lots: readonly NamedLot[];
    readonly lifeRules: ItemLifeRules;
    readonly readToday: ReadToday;
  },
): Promise<LotInflow> {
  if (stated.kind !== 'receipt') {
    return stated;
  }
  const { lots, lifeRules, readToday } = posting;
  const isDatedByReceipt = (lot: NamedLot) =>
    lotToStore(lot, { lifeRules, inflow: stated }).expirySource === 'from_receipt';
  if (!lots.some(isDatedByReceipt)) {
    return stated;
  }
  const today = await readToday();
  return today < stated.receiptDate ? { kind: 'receipt', receiptDate: today } : stated;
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

/**
 * Refuses a new lot made after today at the branch: its shelf life would count from a day that has
 * not come. A lot that exists keeps its date, and only `refuseDifferentFacts` judges its lines.
 */
export async function refuseMadeAfterToday(
  lines: readonly InboundLotLine[],
  posting: {
    readonly stored: StoredLots;
    readonly linesField: string;
    readonly readToday: ReadToday;
  },
): Promise<void> {
  const { stored, linesField, readToday } = posting;
  const datedLots = lines.flatMap(({ itemId, lot }, index) => {
    const manufactureDate = lot?.manufactureDate ?? null;
    if (lot === undefined || manufactureDate === null) {
      return [];
    }
    if (!requireStored(stored, itemId, lot.code).made) {
      return [];
    }
    return [
      { field: `${linesField}.${index}.lot.manufactureDate`, code: lot.code, manufactureDate },
    ];
  });
  if (datedLots.length === 0) {
    return;
  }
  const today = await readToday();
  for (const { field, code, manufactureDate } of datedLots) {
    if (manufactureDate > today) {
      refuseWith(trackingErrors.manufactureDateAfterToday, field, `${code}, ${manufactureDate}`);
    }
  }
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
