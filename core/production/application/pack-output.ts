import type { ReportOutputCommand } from '@loomtiq/contracts';
import { deriveCommandId, type AuditedRow, type CommandSession } from '@loomtiq/write';
import { totalWith } from '../domain';
import { insertDispensing } from '../infra/dispensing-repository';
import type { OrderRow } from '../infra/order-repository';
import { documentOf } from './held-order';
import { auditedDispensing } from './order-audit';
import { postReport, producedLineOf, type JudgedOutput, type PostedReport } from './output-to-post';
import type { DrawnBulk, Packing, PackingMaterial } from './packed-lines';
import type { ProductionPorts } from './ports';
import { changedMeanwhile, requirePort, showRefusalAt } from './refusal';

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

interface LooseBulk extends Pick<DrawnBulk, 'field' | 'stockKeyId'> {
  readonly quantity: DrawnBulk['baseQuantity'];
}

/** The bulk that lies elsewhere. A unit moves once and whole, and loose stock moves once with all that is drawn of it. */
function bulkToMove(packings: readonly JudgedPacking[], { productionPlaceId }: OrderRow) {
  const elsewhere = packings
    .map(({ bulk }) => bulk)
    .filter(({ stock }) => stock.placeId !== productionPlaceId);
  const loose = new Map<string, LooseBulk>();
  const units = new Map<string, DrawnBulk>();
  for (const bulk of elsewhere) {
    const { field, stockKeyId, baseQuantity, stock } = bulk;
    if (stock.handlingUnitId !== null) {
      units.set(stock.handlingUnitId, bulk);
      continue;
    }
    const drawn = loose.get(stockKeyId);
    const quantity = drawn === undefined ? baseQuantity : totalWith(drawn.quantity, baseQuantity);
    loose.set(stockKeyId, { field, stockKeyId, quantity });
  }
  return { loose: [...loose.values()], units: [...units] };
}

type BulkToMove = ReturnType<typeof bulkToMove>;

/** Every lock that the postings of the report need, taken before the first of them. */
export async function lockStockToPack(
  { tx, stamp }: ReportSession,
  { branchId, ports }: PackOptions,
  {
    order,
    packings,
    made,
  }: { order: OrderRow; packings: readonly JudgedPacking[]; made: readonly JudgedOutput[] },
): Promise<void> {
  const { loose, units } = bulkToMove(packings, order);
  const toLocationId = order.productionPlaceId;
  const consumed = packings.flatMap(({ bulk, materials }) => [bulk, ...materials]);
  const pieces = packings.flatMap((packing) => packing.pieces);
  await requirePort(ports.lockStockToProduce, 'lockStockToProduce')(
    { tx, stamp },
    {
      branchId,
      materialRequestId: order.materialRequestId,
      moved: loose.map(({ stockKeyId }) => ({ stockKeyId, toLocationId })),
      movedUnits: units.map(([handlingUnitId]) => ({ handlingUnitId, toLocationId })),
      consumedKeyIds: [...new Set(consumed.map(({ stockKeyId }) => stockKeyId))],
      produced: [...made, ...pieces].map(producedLineOf),
    },
  );
}

/** Brings the bulk to the production place, where alone it can be used up. */
async function moveBulk(
  { input, executeNested }: ReportSession,
  { branchId, ports }: PackOptions,
  { order, toMove: { loose, units } }: { order: OrderRow; toMove: BulkToMove },
): Promise<Moved[]> {
  const { commandId, businessDate, device, note } = input;
  const toLocationId = order.productionPlaceId;
  const sourceDocument = documentOf(order);
  const envelopeOf = (step: string) => {
    const nested = { commandId: deriveCommandId(commandId, step), businessDate, device, note };
    return { ...nested, sourceDocument };
  };
  const showAt = (moved: readonly { readonly field: string }[]) => (error: unknown) =>
    showRefusalAt(error, (field) => {
      const [, index] = /^lines\.(\d+)\b/.exec(field) ?? [];
      return moved[Number(index)]?.field ?? field;
    });
  const posted: Moved[] = [];
  if (loose.length > 0) {
    const lines = loose.map(({ stockKeyId, quantity }) => ({ stockKeyId, quantity, toLocationId }));
    const command = { ...envelopeOf('move_bulk'), lines };
    const transfer = requirePort(ports.transferStock, 'transferStock');
    posted.push(await transfer({ executeNested, branchId, command }).catch(showAt(loose)));
  }
  if (units.length > 0) {
    const lines = units.map(([handlingUnitId]) => ({ handlingUnitId, toLocationId }));
    const command = { ...envelopeOf('move_bulk_units'), lines };
    const transfer = requirePort(ports.transferHandlingUnits, 'transferHandlingUnits');
    const drawn = units.map(([, bulk]) => bulk);
    posted.push(await transfer({ executeNested, branchId, command }).catch(showAt(drawn)));
  }
  return posted;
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
  // Somebody emptied the unit, or moved it, after the stock was looked up.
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
  const audited: AuditedRow[] = [];
  for (const { line, stock, baseQuantity } of materials) {
    const row = await insertDispensing(tx, line, {
      stockKeyId: stock.id,
      lotId: stock.lotId,
      quantityValue: baseQuantity.value,
      quantityUnit: baseQuantity.unit,
      movementId,
      createdByName: actor.label,
      stamp,
    });
    audited.push(auditedDispensing(row));
  }
  return audited;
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
