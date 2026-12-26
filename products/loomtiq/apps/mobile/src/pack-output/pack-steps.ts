import type { ProductionOrder, ProductionOrderOutput, StockLine } from '@loomtiq/contracts';
import type { StepState } from '@loomtiq/mobile-ui';

/** What the operator entered for one packed output, as typed. */
export interface PackedEntry {
  pieces: string;
  /** How much of the lot was used for these pieces. */
  used: string;
}

/** What the operator has scanned and entered so far. */
export interface PackWork {
  order: ProductionOrder | undefined;
  /** The stock a scan found when the lot lies in several places. */
  bulkChoices: readonly StockLine[];
  /** What the pieces are packed from: one lot at one place. */
  bulk: StockLine | undefined;
  /** Where the pieces are put down. */
  place: { locationId: string; path: string } | undefined;
  /** By the number of the output on the order. */
  entries: ReadonlyMap<number, PackedEntry>;
}

const NO_BULK = { bulkChoices: [], bulk: undefined, entries: new Map<number, PackedEntry>() };
export const NOTHING_SCANNED: PackWork = { order: undefined, place: undefined, ...NO_BULK };

const NOTHING_ENTERED: PackedEntry = { pieces: '', used: '' };

export const packedOutputs = ({ outputs }: ProductionOrder): ProductionOrderOutput[] =>
  outputs.filter(({ role }) => role === 'packed');

/** The same order and place, ready for the next lot. */
export const withoutBulk = (work: PackWork): PackWork => ({ ...work, ...NO_BULK });

/** The work after a scan of the lot: the only place it lies in is taken, several wait for the operator. */
export function withBulk(work: PackWork, bulkChoices: readonly StockLine[]): PackWork {
  const [only, another] = bulkChoices;
  return { ...withoutBulk(work), bulkChoices, bulk: another === undefined ? only : undefined };
}

export const entryOf = ({ entries }: PackWork, outputNo: number): PackedEntry =>
  entries.get(outputNo) ?? NOTHING_ENTERED;

export function withEntry(
  work: PackWork,
  outputNo: number,
  changed: Partial<PackedEntry>,
): PackWork {
  const entry = { ...entryOf(work, outputNo), ...changed };
  return { ...work, entries: new Map(work.entries).set(outputNo, entry) };
}

type PackStep = 'scanOrder' | 'scanLot' | 'scanPlace' | 'confirm';

/** The lot and the place may be scanned in either order; the first one missing is the current step. */
export function currentStep({ order, bulk, place }: PackWork): PackStep {
  if (order === undefined) {
    return 'scanOrder';
  }
  if (bulk === undefined) {
    return 'scanLot';
  }
  return place === undefined ? 'scanPlace' : 'confirm';
}

/** Each step is done once what it asks for is there. */
export function stepStates(work: PackWork): Record<PackStep, StepState> {
  const current = currentStep(work);
  const stateOf = (step: PackStep, isDone: boolean): StepState => {
    if (step === current) {
      return 'current';
    }
    return isDone ? 'done' : 'waiting';
  };
  return {
    scanOrder: stateOf('scanOrder', work.order !== undefined),
    scanLot: stateOf('scanLot', work.bulk !== undefined),
    scanPlace: stateOf('scanPlace', work.place !== undefined),
    confirm: stateOf('confirm', false),
  };
}
