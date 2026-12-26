import type {
  ProductionOrder,
  ProductionOrderLine,
  ScanResult,
  StockLine,
} from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import type { StepState } from '@loomtiq/mobile-ui';

type Quantity = StockLine['onHand'];

/** Stock that a line of the order can take: the lot at one place, for one line. */
export interface StockChoice {
  lineId: string;
  stock: StockLine;
}

/** What one scan of a lot, a handling unit or an item label found for the order. */
export interface ScannedStock {
  choices: readonly StockChoice[];
  /** The net weight on the label, when it has one. */
  weight: Quantity | undefined;
}

/** What the operator has scanned and entered so far. */
export interface DispenseWork {
  order: ProductionOrder | undefined;
  scanned: ScannedStock | undefined;
  /** The one the operator chose, or the only one. */
  choice: StockChoice | undefined;
  enteredQuantity: string;
}

const NO_STOCK = { scanned: undefined, choice: undefined, enteredQuantity: '' } as const;
export const NOTHING_SCANNED: DispenseWork = { order: undefined, ...NO_STOCK };

/** The same order, ready for the next scan of stock. */
export const withoutStock = (work: DispenseWork): DispenseWork => ({ ...work, ...NO_STOCK });

type OrderLineId = Pick<ProductionOrderLine, 'item' | 'variant'>;

const isSameItem = (one: OrderLineId, other: OrderLineId): boolean =>
  one.item.id === other.item.id && (one.variant?.id ?? null) === (other.variant?.id ?? null);

/** Packing uses up what the order itself made, so nothing is dispensed against that line. */
const takesOwnOutput = (line: ProductionOrderLine, order: ProductionOrder): boolean =>
  line.packedOutputNo !== null && isSameItem(line, order);

/** The lines that still take a dispensing. */
export const openLines = (order: ProductionOrder): ProductionOrderLine[] =>
  order.lines.filter((line) => line.finished === null && !takesOwnOutput(line, order));

export const lineOf = (order: ProductionOrder, lineId: string): ProductionOrderLine | undefined =>
  order.lines.find((line) => line.lineId === lineId);

/** Every pair of an open line and stock of its item and variant, in the order of the lines. */
export function choicesFor(
  order: ProductionOrder,
  stockLines: readonly StockLine[],
): StockChoice[] {
  return openLines(order).flatMap((line) =>
    stockLines.flatMap((stock) =>
      line.lineId !== null && isSameItem(line, stock) ? [{ lineId: line.lineId, stock }] : [],
    ),
  );
}

/** GS1 identifiers 3100 to 3105: a net weight in kilograms, whose last digit counts the decimals. */
const NET_WEIGHT_IDENTIFIER = /^310([0-5])$/;
const KILOGRAM = 'KGM';
/** The label pads the weight with zeros in front. */
const LEADING_ZEROS = /^0+(?=\d)/;

/** The net weight a GS1 label carries, "001250" under 3102 being 12.5 kg. */
export function weightOnLabel(elements: ScanResult['gs1Elements']): Quantity | undefined {
  for (const { applicationIdentifier, value } of elements ?? []) {
    const decimals = NET_WEIGHT_IDENTIFIER.exec(applicationIdentifier)?.[1];
    if (decimals !== undefined) {
      const kilograms = parseDecimal(value.replace(LEADING_ZEROS, '')).dividedBy(
        parseDecimal('10').pow(decimals),
      );
      return { value: kilograms.toFixed(), unit: KILOGRAM };
    }
  }
  return undefined;
}

/** The work with this stock taken: a weight on the label fills the quantity in when the item is kept in that unit. */
export function withChoice(work: DispenseWork, choice: StockChoice): DispenseWork {
  const weight = work.scanned?.weight;
  const isWeighed = weight !== undefined && weight.unit === choice.stock.onHand.unit;
  return { ...work, choice, enteredQuantity: isWeighed ? weight.value : '' };
}

/** The work after a scan of stock: the only choice is taken, several wait for the operator. */
export function withScannedStock(work: DispenseWork, scanned: ScannedStock): DispenseWork {
  const next = { ...withoutStock(work), scanned };
  const [only, another] = scanned.choices;
  return only !== undefined && another === undefined ? withChoice(next, only) : next;
}

/** The same order, ready for the next lot, with the total of the line that was just dispensed. */
export function afterDispensing(
  work: DispenseWork,
  { orderLineId, dispensed }: { orderLineId: string; dispensed: Quantity },
): DispenseWork {
  const { order } = work;
  if (order === undefined) {
    return work;
  }
  const lines = order.lines.map((line) =>
    line.lineId === orderLineId ? { ...line, dispensed } : line,
  );
  return withoutStock({ ...work, order: { ...order, lines } });
}

/** What the line still asks for, or nothing when it is reached or only a lot can tell (a linked line). */
export function quantityToGo({ rounded, dispensed }: ProductionOrderLine): Quantity | undefined {
  if (rounded === null) {
    return undefined;
  }
  const toGo = parseDecimal(rounded.value).minus(parseDecimal(dispensed.value));
  return toGo.isPositive() && !toGo.isZero()
    ? { value: toGo.toFixed(), unit: rounded.unit }
    : undefined;
}

const DISPENSE_STEPS = ['scanOrder', 'scanLot', 'confirm'] as const;
type DispenseStep = (typeof DISPENSE_STEPS)[number];

function currentStep({ order, choice }: DispenseWork): DispenseStep {
  if (order === undefined) {
    return 'scanOrder';
  }
  return choice === undefined ? 'scanLot' : 'confirm';
}

/** The state of each step for the checklist: those before the current one are done. */
export function stepStates(work: DispenseWork): Record<DispenseStep, StepState> {
  const current = DISPENSE_STEPS.indexOf(currentStep(work));
  const stateOf = (index: number): StepState => {
    if (index < current) {
      return 'done';
    }
    return index === current ? 'current' : 'waiting';
  };
  return { scanOrder: stateOf(0), scanLot: stateOf(1), confirm: stateOf(2) };
}
