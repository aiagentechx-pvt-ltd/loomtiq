import {
  inventoryCommandLimits,
  receivedUnitErrors,
  trackingErrors,
  type LotInput,
  type ReceiveCommand,
  type StockAttribute,
} from '@loomtiq/contracts';
import { addDecimal, compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { AcceptedLine } from './accepted-lines';
import { invalid, refuseWith } from './errors';

type ReceiveLine = ReceiveCommand['lines'][number];

/** One unit a clerk scanned, with the pallet it sits on and the supplier's and measured values. */
export interface ReceivedUnitToPost {
  readonly code: string;
  readonly label: string;
  readonly typeKey: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
  readonly purchaseOrderLineId: string;
  readonly pallet: { readonly code: string; readonly typeKey: string };
  /** The lot its declared package names; null when it names none. */
  readonly lotCode: string | null;
  readonly attributes: readonly StockAttribute[];
}

/** The goods receipt line, and the unit when the receive line stands for one, that a receive line came from. */
interface ReceiveLineOrigin {
  readonly line: AcceptedLine;
  readonly unit: ReceivedUnitToPost | null;
}

/** The receive lines and, at the same positions, where each came from. */
export interface ReceiveLinesToPost {
  readonly lines: ReceiveLine[];
  readonly origins: ReceiveLineOrigin[];
}

/** What a receive line puts in stock: its item, with the lot when the item is tracked by lot. */
type StockToReceive = Pick<ReceiveLine, 'itemId' | 'lot' | 'shortLifeConfirmed'>;

interface PlacedUnit {
  readonly unit: ReceivedUnitToPost;
  readonly entry: AcceptedLine;
}

const ZERO = '0';
const shown = (value: string): string => plainString(parseDecimal(value));

function itemOf(items: ReadonlyMap<string, string>, orderLineId: string): string {
  const itemId = items.get(orderLineId);
  if (!itemId) {
    throw new Error('Order line ' + orderLineId + ' has no item.');
  }
  return itemId;
}

/** The one goods receipt line on the unit's order line. */
function lineOfUnit(lines: readonly AcceptedLine[], unit: ReceivedUnitToPost): AcceptedLine {
  const candidates = lines.filter(
    ({ line }) => line.purchaseOrderLineId === unit.purchaseOrderLineId,
  );
  const [only, ...others] = candidates;
  if (only === undefined) {
    refuseWith(receivedUnitErrors.receivedUnitWithoutLine, 'units', unit.label);
  }
  if (others.length > 0) {
    const numbers = candidates.map(({ line }) => line.lineNumber).join(', ');
    refuseWith(
      receivedUnitErrors.receivedUnitLineAmbiguous,
      'units',
      `${unit.label}, lines ${numbers}`,
    );
  }
  if (unit.quantityUnit !== only.line.unit) {
    throw invalid(
      'units',
      `${unit.label} is counted in ${unit.quantityUnit}, but line ${only.line.lineNumber} is in ${only.line.unit}.`,
    );
  }
  return only;
}

/** A line with units takes exactly the accepted quantity from them. */
function assertUnitsAddUp(
  entry: AcceptedLine,
  lineIndex: number,
  own: readonly PlacedUnit[],
): void {
  if (own.length === 0) {
    return;
  }
  const scanned = own.reduce((total, { unit }) => addDecimal(total, unit.quantityValue), ZERO);
  if (compareDecimal(scanned, entry.accepted) !== 0) {
    refuseWith(
      receivedUnitErrors.receivedUnitsDoNotAddUp,
      `lines.${lineIndex}.quantity`,
      `line ${entry.line.lineNumber}, scanned ${shown(scanned)}, accepted ${shown(entry.accepted)}`,
    );
  }
}

/** A pallet is one thing in one place: its units' lines must share a place. */
function assertPalletsInOnePlace(placed: readonly PlacedUnit[]): void {
  const placeOfPallet = new Map<string, string>();
  for (const { unit, entry } of placed) {
    const place = placeOfPallet.get(unit.pallet.code) ?? entry.line.toLocationId;
    if (place !== entry.line.toLocationId) {
      refuseWith(receivedUnitErrors.palletAtTwoPlaces, 'units', unit.pallet.code);
    }
    placeOfPallet.set(unit.pallet.code, place);
  }
}

/** One receive command takes a limited number of lines, so a receipt with more is refused before anything is posted. */
function assertWithinLineLimit(lineCount: number): void {
  if (lineCount > inventoryCommandLimits.linesMax) {
    refuseWith(
      receivedUnitErrors.receivedUnitsLimitReached,
      'units',
      `${lineCount} receive lines, at most ${inventoryCommandLimits.linesMax}`,
    );
  }
}

type LotDates = Pick<LotInput, 'manufactureDate' | 'expiryDate'>;

const lotKeyOf = (itemId: string, lotCode: string | null) => `${itemId}/${lotCode}`;

/** The dates the lines state for each lot. One lot may be on several lines and be dated on one of them. */
function statedLotDates(
  lines: readonly AcceptedLine[],
  items: ReadonlyMap<string, string>,
): ReadonlyMap<string, LotDates> {
  const datesOfLot = new Map<string, LotDates>();
  for (const { line } of lines) {
    const key = lotKeyOf(itemOf(items, line.purchaseOrderLineId), line.lotCode);
    const earlier = datesOfLot.get(key);
    datesOfLot.set(key, {
      manufactureDate: earlier?.manufactureDate ?? line.lotManufactureDate,
      expiryDate: earlier?.expiryDate ?? line.lotExpiryDate,
    });
  }
  return datesOfLot;
}

/**
 * The lot of a unit, or of a line without units, of an item tracked by lot: the one its package
 * names, or else its line's. The line's dates describe the line's lot only, so a unit of another lot
 * takes the dates of a line that names that lot, or none. Every receive line of a new lot states the
 * same dates, because inventory makes the lot from the first and compares the rest. No origin is stated: the supplier may not be the lot's origin, and a stated origin
 * must agree with the lot already stored.
 */
function lotToReceive(
  entry: AcceptedLine,
  lineIndex: number,
  source: {
    unit: ReceivedUnitToPost | null;
    datesOf: (lotCode: string) => LotDates | undefined;
  },
): LotInput {
  const lotCode = source.unit?.lotCode ?? entry.line.lotCode;
  if (lotCode === null) {
    refuseWith(
      trackingErrors.lotRequired,
      `lines.${lineIndex}.lot`,
      `line ${entry.line.lineNumber}`,
    );
  }
  const ownDates = lotCode === entry.line.lotCode ? entry.line : null;
  const dates = source.datesOf(lotCode);
  return {
    code: lotCode,
    originPartyId: null,
    originLotCode: null,
    manufactureDate: ownDates?.lotManufactureDate ?? dates?.manufactureDate ?? null,
    expiryDate: ownDates?.lotExpiryDate ?? dates?.expiryDate ?? null,
    retestDate: null,
    attributes: [],
  };
}

function receiveLineOfUnit(
  entry: AcceptedLine,
  unit: ReceivedUnitToPost,
  stock: StockToReceive,
): ReceiveLine {
  return {
    ...stock,
    variantId: null,
    quantity: { value: shown(unit.quantityValue), unit: entry.line.unit },
    toLocationId: entry.line.toLocationId,
    handlingUnit: {
      code: unit.code,
      typeKey: unit.typeKey,
      parent: unit.pallet,
      attributes: [...unit.attributes],
    },
    ...(entry.holdForInspection ? { holdForInspection: true } : {}),
  };
}

function receiveLineOfLine(entry: AcceptedLine, stock: StockToReceive): ReceiveLine {
  return {
    ...stock,
    variantId: null,
    quantity: { value: entry.accepted, unit: entry.line.unit },
    toLocationId: entry.line.toLocationId,
    ...(entry.holdForInspection ? { holdForInspection: entry.holdForInspection } : {}),
  };
}

/**
 * The receive lines for a confirm: one per scanned unit on a line that has units, one for a line
 * without units that accepted something. When the item is tracked by lot, each carries the lot of its
 * package, or else of its goods receipt line; inventory refuses a lot on any other item. Refuses a
 * unit with no line or two, units that do not add up to the accepted quantity, a tracked item with
 * no lot code to carry, and a pallet whose units go to two places.
 */
export function receiveLinesOf(input: {
  readonly lines: readonly AcceptedLine[];
  readonly items: ReadonlyMap<string, string>;
  /** Whether each item is tracked by lot, by item id. */
  readonly trackedByLot: ReadonlyMap<string, boolean>;
  readonly units: readonly ReceivedUnitToPost[];
  /** The lines whose lots a person accepted although they have little life left; none when left out. */
  readonly shortLifeConfirmedLineIds?: ReadonlySet<string>;
}): ReceiveLinesToPost {
  const placed = input.units.map((unit) => ({ unit, entry: lineOfUnit(input.lines, unit) }));
  const datesOfLot = statedLotDates(input.lines, input.items);
  const posted: { receive: ReceiveLine; origin: ReceiveLineOrigin }[] = [];
  input.lines.forEach((entry, lineIndex) => {
    const own = placed.filter((candidate) => candidate.entry === entry);
    assertUnitsAddUp(entry, lineIndex, own);
    const itemId = itemOf(input.items, entry.line.purchaseOrderLineId);
    const stockOf = (unit: ReceivedUnitToPost | null): StockToReceive =>
      input.trackedByLot.get(itemId)
        ? {
            itemId,
            lot: lotToReceive(entry, lineIndex, {
              unit,
              datesOf: (lotCode) => datesOfLot.get(lotKeyOf(itemId, lotCode)),
            }),
            ...(input.shortLifeConfirmedLineIds?.has(entry.line.id)
              ? { shortLifeConfirmed: true }
              : {}),
          }
        : { itemId };
    for (const { unit } of own) {
      posted.push({
        receive: receiveLineOfUnit(entry, unit, stockOf(unit)),
        origin: { line: entry, unit },
      });
    }
    if (own.length === 0 && compareDecimal(entry.accepted, ZERO) > 0) {
      posted.push({
        receive: receiveLineOfLine(entry, stockOf(null)),
        origin: { line: entry, unit: null },
      });
    }
  });
  assertPalletsInOnePlace(placed);
  assertWithinLineLimit(posted.length);
  return {
    lines: posted.map(({ receive }) => receive),
    origins: posted.map(({ origin }) => origin),
  };
}
