import type { ReportOutputCommand } from '@loomtiq/contracts';
import { deriveCommandId, type AuditedRow, type CommandSession } from '@loomtiq/write';
import { totalWith } from '../domain';
import { insertDispensings } from '../infra/dispensing-repository';
import type { OrderRow } from '../infra/order-repository';
import { documentOf } from './held-order';
import { auditedDispensing } from './order-audit';
import {
  postReport,
  producedLineOf,
  type JudgedOutput,
  type PostedReport,
  type StockToConsume,
} from './output-to-post';
import type { DrawnBulk, Packing, PackingMaterial } from './packed-lines';
import type { ProductionPorts } from './ports';
import { changedMeanwhile, requirePort, showRefusalAt } from './refusal';

/** Where a move of inventory refuses one of its lines. */
const MOVED_LINE_FIELD = /^lines\.(\d+)\b/;

type ReportSession = CommandSession<ReportOutputCommand>;

interface PackOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** A packing whose pieces have been judged. */
export interface JudgedPacking extends Omit<Packing, 'pieces'> {
  readonly pieces: readonly JudgedOutput[];
}

/** One movement that brought bulk to the production place: from which stock key to which. */
interface Moved {
  readonly movementId: string;
  readonly lines: readonly { readonly fromStockKeyId: string; readonly toStockKeyId: string }[];
}

/** The bulk that lies elsewhere. A unit moves once and whole, and loose stock moves once with all that is drawn of it. */
function bulkToMove(packings: readonly JudgedPacking[], { productionPlaceId }: OrderRow) {
  const elsewhere = packings
    .map(({ bulk }) => bulk)
    .filter(({ stock }) => stock.placeId !== productionPlaceId);
  const loose = new Map<string, StockToConsume>();
  const units = new Map<string, DrawnBulk>();
  for (const bulk of elsewhere) {
    const { stockKeyId, stock } = bulk;
    if (stock.handlingUnitId !== null) {
      units.set(stock.handlingUnitId, bulk);
      continue;
    }
    const sameStock = elsewhere.filter((other) => other.stockKeyId === stockKeyId);
    const drawn = sameStock.map(({ baseQuantity }) => baseQuantity).reduce(totalWith);
    // Inventory judges the decimals of what was typed, so what one line draws goes as it was typed.
    const quantity = sameStock.length === 1 ? bulk.quantity : drawn;
    loose.set(stockKeyId, { field: bulk.field, stockKeyId, quantity });
  }
  return { loose: [...loose.values()], units: [...units] };
}

type BulkToMove = ReturnType<typeof bulkToMove>;

/** Inventory counts the lines it moves, and the person the lines of the report. */
const showAtBulk = (error: unknown, moved: readonly Pick<StockToConsume, 'field'>[]): never =>
  showRefusalAt(error, (field) => {
    const [, index] = MOVED_LINE_FIELD.exec(field) ?? [];
    return moved[Number(index)]?.field ?? field;
  });

/** Every lock that the postings of the report need, taken before the first of them. */
export async function lockStockToPack(
  { tx, stamp }: ReportSession,
  { branchId, ports }: PackOptions,
  toPost: {
    readonly order: OrderRow;
    readonly packings: readonly JudgedPacking[];
    readonly made: readonly JudgedOutput[];
  },
): Promise<void> {
  const { order, packings, made } = toPost;
  const { loose, units } = bulkToMove(packings, order);
  const toLocationId = order.productionPlaceId;
  const consumed = packings.flatMap(({ bulk, materials }) => [bulk, ...materials]);
  const pieces = packings.flatMap((packing) => packing.pieces);
  const lock = requirePort(ports.lockStockToProduce, 'lockStockToProduce');
  await lock(
    { tx, stamp },
    {
      branchId,
      materialRequestId: order.materialRequestId,
      moved: loose.map(({ stockKeyId }) => ({ stockKeyId, toLocationId })),
      movedUnits: units.map(([handlingUnitId]) => ({ handlingUnitId, toLocationId })),
      consumedKeyIds: [...new Set(consumed.map(({ stockKeyId }) => stockKeyId))],
      produced: [...made, ...pieces].map(producedLineOf),
    },
    // Of the moved stock it refuses units alone.
  ).catch((error: unknown) =>
    showAtBulk(
      error,
      units.map(([, bulk]) => bulk),
    ),
  );
}

/** What both moves of a report say alike. `step` gives each its own id, the same on a retry. */
function envelopeOf({ input }: ReportSession, order: OrderRow, step: string) {
  const { commandId, businessDate, device, note } = input;
  const nested = { commandId: deriveCommandId(commandId, step), businessDate, device, note };
  return { ...nested, sourceDocument: documentOf(order) };
}

function moveLoose(
  session: ReportSession,
  { branchId, ports }: PackOptions,
  { order, loose }: Pick<BulkToMove, 'loose'> & { readonly order: OrderRow },
): Promise<Moved> {
  const { executeNested } = session;
  const toLocationId = order.productionPlaceId;
  const lines = loose.map(({ stockKeyId, quantity }) => ({ stockKeyId, quantity, toLocationId }));
  const command = { ...envelopeOf(session, order, 'move_bulk'), lines };
  const transfer = requirePort(ports.transferStock, 'transferStock');
  return transfer({ executeNested, branchId, command }).catch((error: unknown) =>
    showAtBulk(error, loose),
  );
}

function moveUnits(
  session: ReportSession,
  { branchId, ports }: PackOptions,
  { order, units }: Pick<BulkToMove, 'units'> & { readonly order: OrderRow },
): Promise<Moved> {
  const { executeNested } = session;
  const toLocationId = order.productionPlaceId;
  const lines = units.map(([handlingUnitId]) => ({ handlingUnitId, toLocationId }));
  const command = { ...envelopeOf(session, order, 'move_bulk_units'), lines };
  const transfer = requirePort(ports.transferHandlingUnits, 'transferHandlingUnits');
  return transfer({ executeNested, branchId, command }).catch((error: unknown) =>
    showAtBulk(
      error,
      units.map(([, bulk]) => bulk),
    ),
  );
}

/** Brings the bulk to the production place, where alone it can be used up. */
async function moveBulk(
  session: ReportSession,
  options: PackOptions,
  { order, toMove: { loose, units } }: { order: OrderRow; toMove: BulkToMove },
): Promise<Moved[]> {
  const moved: Moved[] = [];
  if (loose.length > 0) {
    moved.push(await moveLoose(session, options, { order, loose }));
  }
  if (units.length > 0) {
    moved.push(await moveUnits(session, options, { order, units }));
  }
  return moved;
}

/** The stock key the bulk is consumed from: its own, or the one it got at the production place. */
function keyAtTheLine(
  { stock }: DrawnBulk,
  { productionPlaceId }: OrderRow,
  moved: readonly Moved[],
): string {
  if (stock.placeId === productionPlaceId) {
    return stock.id;
  }
  const line = moved
    .flatMap(({ lines }) => lines)
    .find(({ fromStockKeyId }) => fromStockKeyId === stock.id);
  // Somebody took this stock out of the unit after it was looked up.
  if (line === undefined) {
    throw changedMeanwhile();
  }
  return line.toStockKeyId;
}

/** Stores what a packing took for the lines of the order, so that their totals count it. */
async function storeMaterials(
  { tx, actor, stamp }: ReportSession,
  materials: readonly PackingMaterial[],
  movementId: string,
): Promise<AuditedRow[]> {
  const dispensings = materials.map(({ line, stock, baseQuantity }) => ({
    line,
    stockKeyId: stock.id,
    lotId: stock.lotId,
    quantityValue: baseQuantity.value,
    quantityUnit: baseQuantity.unit,
    movementId,
    createdByName: actor.label,
  }));
  return (await insertDispensings(tx, stamp, dispensings)).map(auditedDispensing);
}

interface PostedPackings {
  /** Those that brought the bulk to the production place. */
  readonly movedBy: readonly string[];
  readonly reports: readonly (PostedReport & { readonly packing: JudgedPacking })[];
  readonly auditedRows: readonly AuditedRow[];
}

/**
 * Posts one movement for each packed line: it uses up the bulk and the materials, and brings in the
 * pieces (ADR-0039 D6). Inventory links what a movement uses to everything it brings in, so two bulk
 * lots never share one. `lockStockToPack` comes first.
 */
export async function postPackings(
  session: ReportSession,
  options: PackOptions,
  { order, packings }: { order: OrderRow; packings: readonly JudgedPacking[] },
): Promise<PostedPackings> {
  const toMove = bulkToMove(packings, order);
  const moved = await moveBulk(session, options, { order, toMove });
  const reports = [];
  const auditedRows: AuditedRow[] = [];
  for (const packing of packings) {
    const { field, bulk, materials, pieces } = packing;
    const drawn = { ...bulk, stockKeyId: keyAtTheLine(bulk, order, moved) };
    const report = {
      step: `report_packed:${field}`,
      consumed: [drawn, ...materials],
      produced: pieces,
    };
    const posted = await postReport(session, options, { order, report });
    reports.push({ ...posted, packing });
    auditedRows.push(...(await storeMaterials(session, materials, posted.movementId)));
  }
  return { movedBy: moved.map(({ movementId }) => movementId), reports, auditedRows };
}
