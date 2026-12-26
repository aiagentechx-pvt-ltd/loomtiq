import { productionFloorErrors, type ReportOutputCommand } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import { judgeDispensing, judgeStock, totalWith } from '../domain';
import {
  orderLinesOf,
  type OrderLineRow,
  type OrderOutputRow,
  type OrderRow,
} from '../infra/order-repository';
import { takesBulk } from './bulk-line';
import { baseQuantityFor } from './held-line';
import { itemText } from './item-lookup';
import { judgedLinesOf, refusedFieldOf } from './judged-line';
import { PRODUCTION_PLACE } from './order-content';
import { lotNamed, type OutputToPost, type StockToConsume } from './output-to-post';
import type { LotRecord, ProductionPorts, StockRecord } from './ports';
import { storedId, storedRef } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort } from './refusal';
import { stockAtTheLineIn, stockByKey, stockForLineIn } from './stock-for-line';

type PackedLine = Extract<ReportOutputCommand['lines'][number], { kind: 'packed' }>;

/** A packed line of a report, with where the request names it. */
export interface NamedPackedLine {
  readonly field: string;
  readonly packed: PackedLine;
}

/** What a packing takes for a line of the order: a container, a label. It counts as a dispensing. */
export interface PackingMaterial extends StockToConsume {
  readonly line: OrderLineRow;
  readonly stock: StockRecord;
  readonly baseQuantity: Quantity;
}

/** The main output that is drawn for the pieces, wherever it lies. */
export interface DrawnBulk extends StockToConsume {
  readonly stock: StockRecord;
  readonly baseQuantity: Quantity;
}

export interface Packing {
  readonly field: string;
  readonly bulk: DrawnBulk;
  readonly materials: readonly PackingMaterial[];
  readonly pieces: readonly OutputToPost[];
}

type StockById = ReadonlyMap<string, StockRecord>;

interface PackingContext {
  readonly tx: AppDatabase;
  readonly ports: ProductionPorts;
  readonly order: OrderRow;
  readonly outputs: readonly OrderOutputRow[];
  /** Who packs. */
  readonly packedById: string;
  /** Today at the branch. */
  readonly today: string;
}

function packedOutputOf(
  { field, packed }: NamedPackedLine,
  outputs: readonly OrderOutputRow[],
): OrderOutputRow {
  const ref = storedRef(packed);
  const output = outputs.find(
    (candidate) => candidate.role === 'packed' && itemText(candidate) === itemText(ref),
  );
  if (output === undefined) {
    const { outputNotOfOrder } = productionFloorErrors;
    throw new ProductionRefusal(outputNotOfOrder, `${field}.itemId`, itemText(ref));
  }
  return output;
}

/** The bulk drawn: what the order makes, released and still good. */
function bulkOf(
  { order, today }: PackingContext,
  { field: lineField, packed }: NamedPackedLine,
  { stockById, bulkLine }: { stockById: StockById; bulkLine: OrderLineRow },
): DrawnBulk {
  const field = `${lineField}.bulk`;
  const stockField = `${field}.stockKeyId`;
  const { stockKeyId, quantity } = packed.bulk;
  const stock = stockForLineIn(stockById, {
    stockKeyId,
    field: stockField,
    order,
    line: bulkLine,
  });
  const refused = judgeStock(stock, today);
  if (refused !== null) {
    throw new ProductionRefusal(refused.refusal, stockField, refused.detail);
  }
  const baseQuantity = baseQuantityFor(quantity, bulkLine, `${field}.quantity`);
  return { field, stockKeyId: stock.id, quantity, stock, baseQuantity };
}

/**
 * Refuses bulk that lies at any other production place, because another order may be filling from it.
 * Whether one is, is not looked up. A store or a quality place is fine: released bulk stays where it
 * was inspected.
 */
async function assertNotAtAnotherLine(
  { tx, ports, order }: PackingContext,
  drawn: readonly DrawnBulk[],
): Promise<void> {
  const elsewhere = drawn.filter(({ stock }) => stock.placeId !== order.productionPlaceId);
  if (elsewhere.length === 0) {
    return;
  }
  const placeIds = [...new Set(elsewhere.map(({ stock }) => stock.placeId))];
  const places = await requirePort(ports.lookupPlaces, 'lookupPlaces')(tx, placeIds);
  for (const { field, stock } of elsewhere) {
    const place = places.get(stock.placeId);
    if (place === undefined) {
      throw new Error(`The host's lookup does not know place ${stock.placeId}.`);
    }
    if (place.locationType === PRODUCTION_PLACE) {
      refuseField(
        `${field}.stockKeyId`,
        `This bulk is at another production place, ${place.code}. Bring it to the store or to the place of this order first.`,
      );
    }
  }
}

/** The order line that a material names: one of this packed item, not finished, and not the bulk. */
function materialLineOf(
  { orderLineId, field }: { readonly orderLineId: string; readonly field: string },
  {
    order,
    lines,
    output,
  }: { order: OrderRow; lines: readonly OrderLineRow[]; output: OrderOutputRow },
): OrderLineRow {
  const line = lines.find(({ id }) => id === storedId(orderLineId));
  if (line === undefined) {
    throw new ProductionRefusal(productionFloorErrors.lineNotFound, field, orderLineId);
  }
  if (line.packedOutputNumber !== output.outputNumber || takesBulk(line, order)) {
    refuseField(field, `Line ${line.lineNumber} is not for a material of this packed item.`);
  }
  if (line.finishedAt !== null) {
    const { lineFinished } = productionFloorErrors;
    throw new ProductionRefusal(lineFinished, field, `line ${line.lineNumber}`);
  }
  return line;
}

/** Where the materials of a packed line are found, and the packed output they are for. */
interface MaterialSources {
  readonly stockById: StockById;
  readonly lines: readonly OrderLineRow[];
  readonly output: OrderOutputRow;
}

const materialsOf = (
  order: OrderRow,
  { field: lineField, packed }: NamedPackedLine,
  { stockById, lines, output }: MaterialSources,
): PackingMaterial[] =>
  packed.materials.map(({ orderLineId, stockKeyId, quantity }, index) => {
    const field = `${lineField}.materials.${index}`;
    const named = { orderLineId, field: `${field}.orderLineId` };
    const line = materialLineOf(named, { order, lines, output });
    const stockField = `${field}.stockKeyId`;
    const stock = stockAtTheLineIn(stockById, { stockKeyId, field: stockField, order, line });
    const baseQuantity = baseQuantityFor(quantity, line, `${field}.quantity`);
    return { field, stockKeyId: stock.id, quantity, line, stock, baseQuantity };
  });

/** The lot of stock that was found, which inventory therefore knows. */
export function requireLot(lots: ReadonlyMap<string, LotRecord>, lotId: string): LotRecord {
  const lot = lots.get(lotId);
  if (lot === undefined) {
    throw new Error(`Inventory does not know lot ${lotId}.`);
  }
  return lot;
}

/** The lot of the pieces: the code and the manufacture date of the bulk lot. None for an item that is not tracked by lot. */
function lotOfPieces(
  output: OrderOutputRow,
  trackedByLot: ReadonlyMap<string, boolean>,
  bulkLot: LotRecord | null,
): OutputToPost['lot'] {
  if (bulkLot === null || trackedByLot.get(output.itemId) !== true) {
    return undefined;
  }
  return lotNamed(bulkLot.code, bulkLot.manufactureDate);
}

/** Pieces are counted in the unit the order counts them in, never weighed. */
function piecesOf(
  { field, packed }: NamedPackedLine,
  output: OrderOutputRow,
  lot: OutputToPost['lot'],
): OutputToPost[] {
  return packed.pieces.map(({ quantity, toLocationId, handlingUnit }, index) => {
    const pieceField = `${field}.pieces.${index}`;
    if (quantity.unit !== output.expectedUnit) {
      refuseField(`${pieceField}.quantity`, `Count the pieces in ${output.expectedUnit}.`);
    }
    return {
      field: pieceField,
      itemField: `${field}.itemId`,
      lotField: `${field}.bulk.stockKeyId`,
      output,
      quantity,
      toLocationId,
      handlingUnit: handlingUnit ?? undefined,
      lot,
    };
  });
}

/** Judges each material as a dispensing. Several may be for one line, so its total grows from one to the next. */
async function judgeMaterials(
  { tx, ports, packedById, today }: PackingContext,
  materials: readonly PackingMaterial[],
): Promise<void> {
  const orderLines = materials.map(({ line }) => line);
  const judged = await judgedLinesOf(tx, orderLines, ports);
  for (const { field, line: orderLine, stock, baseQuantity: quantity } of materials) {
    const line = judged.get(orderLine.id);
    if (line === undefined) {
      throw new Error(`Order line ${orderLine.id} was not judged.`);
    }
    const refused = judgeDispensing({ line, stock, quantity, dispensedById: packedById, today });
    if (refused !== null) {
      const refusedField = `${field}.${refusedFieldOf(refused.refusal)}`;
      throw new ProductionRefusal(refused.refusal, refusedField, refused.detail);
    }
    judged.set(orderLine.id, { ...line, dispensed: totalWith(line.dispensed, quantity) });
  }
}

/** The packed lines of a report, checked against the order. Nothing is posted yet. */
export async function packingsOf(
  context: PackingContext,
  named: readonly NamedPackedLine[],
): Promise<Packing[]> {
  if (named.length === 0) {
    return [];
  }
  const { tx, ports, order, outputs } = context;
  const lines = await orderLinesOf(tx, order.id);
  const stockById = await stockByKey(
    tx,
    ports,
    named.flatMap(({ packed: { bulk, materials } }) =>
      [bulk, ...materials].map(({ stockKeyId }) => stockKeyId),
    ),
  );
  const drafts = named.map((line) => {
    const output = packedOutputOf(line, outputs);
    const bulkLine = lines.find(
      (candidate) =>
        candidate.packedOutputNumber === output.outputNumber && takesBulk(candidate, order),
    );
    if (bulkLine === undefined) {
      throw new Error(`Packed output ${output.id} has no line for the bulk.`);
    }
    const bulk = bulkOf(context, line, { stockById, bulkLine });
    const materials = materialsOf(order, line, { stockById, lines, output });
    return { line, output, bulk, materials };
  });
  await assertNotAtAnotherLine(
    context,
    drafts.map(({ bulk }) => bulk),
  );
  await judgeMaterials(
    context,
    drafts.flatMap(({ materials }) => materials),
  );
  const lotIds = [...new Set(drafts.flatMap(({ bulk }) => bulk.stock.lotId ?? []))];
  const lots = await requirePort(ports.describeLots, 'describeLots')(tx, lotIds);
  const itemIds = [...new Set(drafts.map(({ output }) => output.itemId))];
  const trackedByLot = await requirePort(ports.itemsTrackedByLot, 'itemsTrackedByLot')(tx, itemIds);
  return drafts.map(({ line, output, bulk, materials }) => {
    const { lotId } = bulk.stock;
    const bulkLot = lotId === null ? null : requireLot(lots, lotId);
    const lot = lotOfPieces(output, trackedByLot, bulkLot);
    return { field: line.field, bulk, materials, pieces: piecesOf(line, output, lot) };
  });
}
