import {
  dispatchErrors,
  entryDecimalsErrors,
  inventoryCommandLimits,
  type DispatchLineInput,
  type stockStatuses,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal, parseDecimal, subtractDecimal } from '@loomtiq/decimal';
import { isKnownUnit, unitDecimals } from '@loomtiq/quantity';
import type { CommandSession } from '@loomtiq/write';
import type { NewDispatchLine, OpenDispatchTargets } from '../infra/dispatch-repository';
import type { EntryDecimals, HandlingUnitFacts, ShippingPorts, StockLineFacts } from './ports';
import { refuseWith } from './refusal';

const AVAILABLE = 'available' satisfies (typeof stockStatuses)[number];
const DISPATCHABLE_PLACE_TYPES: readonly string[] = ['storage', 'staging'];
const NONE = '0';

type StockInput = Extract<DispatchLineInput, { kind: 'stock' }>;
type UnitInput = Extract<DispatchLineInput, { kind: 'unit' }>;

/** What the owner of stock reports for the ids a dispatch names, found by lower-case id. */
export interface DispatchFacts {
  readonly stock: ReadonlyMap<string, StockLineFacts>;
  readonly units: ReadonlyMap<string, HandlingUnitFacts>;
  readonly contents: ReadonlyMap<string, StockLineFacts>;
  /** The answer for each unit of the loose lines. */
  readonly entryDecimals: ReadonlyMap<string, EntryDecimals>;
}

interface CheckAsk {
  readonly branchId: string;
  readonly facts: DispatchFacts;
}

/** A line that passed the stock checks, with the facts the later steps need. */
export type CheckedLine =
  | { kind: 'stock'; index: number; input: StockInput; found: StockLineFacts }
  | { kind: 'unit'; index: number; unit: HandlingUnitFacts; contents: StockLineFacts[] };

/** The contract allows ids in any case. */
const lowerId = (id: string): string => id.toLowerCase();

async function describeKeys(
  tx: AppDatabase,
  ports: ShippingPorts,
  stockKeyIds: readonly string[],
): Promise<ReadonlyMap<string, StockLineFacts>> {
  if (stockKeyIds.length === 0) {
    return new Map();
  }
  const lines = await ports.describeStockLines(tx, stockKeyIds);
  return new Map(lines.map((line) => [lowerId(line.stockKeyId), line]));
}

/** At most four port calls, however many lines: loose keys, named units, the units' keys, decimals. */
export async function describeLines(
  session: Pick<CommandSession<unknown>, 'tx' | 'scope'>,
  options: { readonly branchId: string; readonly ports: ShippingPorts },
  lines: readonly DispatchLineInput[],
): Promise<DispatchFacts> {
  const { tx, scope } = session;
  const { branchId, ports } = options;
  const stockKeyIds = lines.flatMap((line) =>
    line.kind === 'stock' ? [lowerId(line.stockKeyId)] : [],
  );
  const unitIds = lines.flatMap((line) =>
    line.kind === 'unit' ? [lowerId(line.handlingUnitId)] : [],
  );
  const stock = await describeKeys(tx, ports, stockKeyIds);
  const units: ReadonlyMap<string, HandlingUnitFacts> =
    unitIds.length > 0 ? await ports.describeHandlingUnits(tx, unitIds) : new Map();
  const contentKeyIds = [...units.values()].flatMap((unit) =>
    unit.contents.map((content) => lowerId(content.stockKeyId)),
  );
  const contents = await describeKeys(tx, ports, contentKeyIds);
  const unitCodes = [
    ...new Set(lines.flatMap((line) => (line.kind === 'stock' ? [line.quantity.unit] : []))),
  ];
  const entryDecimals: ReadonlyMap<string, EntryDecimals> =
    unitCodes.length > 0
      ? await ports.entryDecimals(tx, { scope, branchId, unitCodes })
      : new Map();
  return { stock, units, contents, entryDecimals };
}

const where = (line: StockLineFacts) => `${line.location.code}, ${line.item.code}`;

const hasReserved = (line: StockLineFacts) =>
  line.reserved !== null && compareDecimal(line.reserved.value, NONE) > 0;

/** The most decimals a loose quantity in the unit may have; undefined when no table knows the unit. */
function allowedDecimalsOf(answer: EntryDecimals, unit: string): number | undefined {
  if ('decimals' in answer) {
    return answer.decimals;
  }
  return isKnownUnit(unit) ? unitDecimals(unit) : undefined;
}

/** ADR-0012: the server refuses extra decimals, never rounds. Trailing zeros are not decimals. */
function isTooPrecise(decimals: number, value: string, found: StockLineFacts): boolean {
  if (parseDecimal(value).decimalPlaces() <= decimals) {
    return false;
  }
  // Old stock that holds a fraction is never stranded: all of it, or all that is not reserved, may go.
  const unreserved = subtractDecimal(found.onHand.value, found.reserved?.value ?? NONE);
  return ![found.onHand.value, unreserved].some((rest) => compareDecimal(value, rest) === 0);
}

function assertEntryDecimals(
  index: number,
  input: StockInput,
  known: Pick<DispatchFacts, 'entryDecimals'> & { readonly found: StockLineFacts },
): void {
  const { found, entryDecimals } = known;
  const { value, unit } = input.quantity;
  const field = `lines.${index}.quantity`;
  const answer = entryDecimals.get(unit);
  if (answer === undefined) {
    throw new Error(`The entry decimals of unit ${unit} were asked for and not answered.`);
  }
  if (answer.kind === 'unit_not_mapped') {
    refuseWith(entryDecimalsErrors.unitNotMapped, field, `${where(found)}: ${unit}`);
  }
  const decimals = allowedDecimalsOf(answer, unit);
  if (decimals !== undefined && isTooPrecise(decimals, value, found)) {
    const detail = `${where(found)}: ${value} ${unit}, at most ${decimals} decimals`;
    refuseWith(dispatchErrors.quantityTooPrecise, field, detail);
  }
}

function checkLooseLine(index: number, input: StockInput, ask: CheckAsk): CheckedLine {
  const field = `lines.${index}.stockKeyId`;
  const found = ask.facts.stock.get(lowerId(input.stockKeyId));
  if (!found || found.branchId !== ask.branchId) {
    return refuseWith(dispatchErrors.stockLineNotFound, field, input.stockKeyId);
  }
  if (found.handlingUnit) {
    const detail = `${where(found)}: unit ${found.handlingUnit.code}`;
    refuseWith(dispatchErrors.stockInHandlingUnit, field, detail);
  }
  if (found.status !== AVAILABLE || !DISPATCHABLE_PLACE_TYPES.includes(found.location.type)) {
    const detail = `${where(found)}: ${found.status} in a ${found.location.type} place`;
    refuseWith(dispatchErrors.stockNotDispatchable, field, detail);
  }
  if (input.quantity.unit !== found.onHand.unit) {
    const detail = `${where(found)}: ${input.quantity.unit}, base unit ${found.onHand.unit}`;
    refuseWith(dispatchErrors.quantityNotInBaseUnit, `lines.${index}.quantity`, detail);
  }
  assertEntryDecimals(index, input, { found, entryDecimals: ask.facts.entryDecimals });
  return { kind: 'stock', index, input, found };
}

const holdsAll = (outer: HandlingUnitFacts, inner: HandlingUnitFacts) =>
  inner.contents.every((content) =>
    outer.contents.some((outerContent) => outerContent.stockKeyId === content.stockKeyId),
  );

/**
 * A unit is inside another named unit when that one holds all its keys, and either holds more or
 * this one has a parent. With equal keys the other may be this unit's own child, which is refused
 * on its own line.
 */
function insideNamedUnit(
  unit: HandlingUnitFacts,
  named: readonly HandlingUnitFacts[],
): HandlingUnitFacts | undefined {
  return named.find(
    (other) =>
      other.id !== unit.id &&
      other.parentId !== unit.id &&
      holdsAll(other, unit) &&
      (other.contents.length > unit.contents.length || unit.parentId !== null),
  );
}

function checkUnitLine(index: number, input: UnitInput, ask: CheckAsk): CheckedLine {
  const field = `lines.${index}.handlingUnitId`;
  const unit = ask.facts.units.get(lowerId(input.handlingUnitId));
  if (!unit || unit.branchId !== ask.branchId) {
    return refuseWith(dispatchErrors.unitNotFound, field, input.handlingUnitId);
  }
  const refuseNotDispatchable: (reason: string) => never = (reason) =>
    refuseWith(dispatchErrors.unitNotDispatchable, field, `${unit.code}: ${reason}`);
  if (!unit.place || unit.contents.length === 0) {
    refuseNotDispatchable('it holds nothing');
  }
  const contents = unit.contents.map(
    (content) =>
      ask.facts.contents.get(lowerId(content.stockKeyId)) ??
      refuseNotDispatchable(`key ${content.stockKeyId} has no stock`),
  );
  for (const line of contents) {
    if (line.location.id !== unit.place.id) {
      refuseNotDispatchable(`stock is in more than one place, including ${line.location.code}`);
    }
    if (!DISPATCHABLE_PLACE_TYPES.includes(line.location.type)) {
      refuseNotDispatchable(`stock is in a ${line.location.type} place (${line.location.code})`);
    }
    if (line.status !== AVAILABLE || hasReserved(line)) {
      refuseNotDispatchable(`${line.item.code} is ${line.status} or reserved`);
    }
  }
  const outer = insideNamedUnit(unit, [...ask.facts.units.values()]);
  if (outer) {
    refuseWith(dispatchErrors.unitInsideNamedUnit, field, `${unit.code} is inside ${outer.code}`);
  }
  return { kind: 'unit', index, unit, contents };
}

/** Steps 4 and 5: the first refusal in line order, or every line with its facts. */
export function checkLines(lines: readonly DispatchLineInput[], ask: CheckAsk): CheckedLine[] {
  return lines.map((input, index) =>
    input.kind === 'stock' ? checkLooseLine(index, input, ask) : checkUnitLine(index, input, ask),
  );
}

/** Gate-out takes every key in one command, so a dispatch with more keys could never leave. */
export function assertKeyCount(checked: readonly CheckedLine[]): void {
  const count = checked.reduce(
    (total, line) => total + (line.kind === 'stock' ? 1 : line.contents.length),
    0,
  );
  if (count > inventoryCommandLimits.linesMax) {
    const detail = `${count} stock keys, at most ${inventoryCommandLimits.linesMax}`;
    refuseWith(dispatchErrors.tooManyKeys, 'lines', detail);
  }
}

/** What the open-dispatch query is asked: the loose keys, the units' keys and the units. */
export function openTargetsAsk(checked: readonly CheckedLine[]) {
  return {
    stockKeyIds: checked.flatMap((line) =>
      line.kind === 'stock'
        ? [line.found.stockKeyId]
        : line.contents.map((content) => content.stockKeyId),
    ),
    unitIds: checked.flatMap((line) => (line.kind === 'unit' ? [line.unit.id] : [])),
  };
}

const openOf = (open: OpenDispatchTargets, stockKeyId: string) =>
  open.openByStockKey.get(stockKeyId) ?? NONE;

function assertLooseFree(line: Extract<CheckedLine, { kind: 'stock' }>, open: OpenDispatchTargets) {
  const { found, input, index } = line;
  const taken = openOf(open, found.stockKeyId);
  const unreserved = subtractDecimal(found.onHand.value, found.reserved?.value ?? NONE);
  const free = subtractDecimal(unreserved, taken);
  if (compareDecimal(free, input.quantity.value) < 0) {
    const detail = `${where(found)}: free ${free}, asked ${input.quantity.value}, taken ${taken}`;
    refuseWith(dispatchErrors.stockOnOtherDispatches, `lines.${index}.stockKeyId`, detail);
  }
}

function assertUnitFree(line: Extract<CheckedLine, { kind: 'unit' }>, open: OpenDispatchTargets) {
  const keyTaken = line.contents.some(
    (content) => compareDecimal(openOf(open, content.stockKeyId), NONE) > 0,
  );
  if (keyTaken || open.namedUnitIds.has(line.unit.id)) {
    const detail = `${line.unit.code} is already on a dispatch`;
    refuseWith(dispatchErrors.stockOnOtherDispatches, `lines.${line.index}.handlingUnitId`, detail);
  }
}

/** Step 6: free is on-hand less reserved less what ready dispatches already take. */
export function assertNotOnOtherDispatches(
  checked: readonly CheckedLine[],
  open: OpenDispatchTargets,
): void {
  for (const line of checked) {
    if (line.kind === 'stock') {
      assertLooseFree(line, open);
    } else {
      assertUnitFree(line, open);
    }
  }
}

interface KeyHeld {
  readonly facts: StockLineFacts;
  readonly held: Pick<NewDispatchLine, 'quantity' | 'holdingUnit' | 'namedUnit'>;
}

/** One snapshot row per stock key, numbered in order. A unit gives one row per key it holds. */
export function snapshotRows(checked: readonly CheckedLine[]): NewDispatchLine[] {
  const keys = checked.flatMap((line): KeyHeld[] => {
    if (line.kind === 'stock') {
      const held = { quantity: line.input.quantity, holdingUnit: null, namedUnit: null };
      return [{ facts: line.found, held }];
    }
    const named = { id: line.unit.id, code: line.unit.code };
    return line.contents.map((content) => {
      const holder = content.handlingUnit ?? { ...named, typeKey: line.unit.typeKey };
      return {
        facts: content,
        held: { quantity: content.onHand, holdingUnit: holder, namedUnit: named },
      };
    });
  });
  return keys.map(({ facts, held }, position) => ({
    lineNumber: position + 1,
    stockKeyId: facts.stockKeyId,
    itemId: facts.item.id,
    itemCode: facts.item.code,
    itemName: facts.item.name,
    placeId: facts.location.id,
    placeCode: facts.location.code,
    lotCode: facts.lot?.code ?? null,
    variant: facts.variant,
    ...held,
  }));
}
