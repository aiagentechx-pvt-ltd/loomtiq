import {
  inventoryCommandLimits,
  lotInputsSchema,
  type LotInputs,
  type lotTraceLevels,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { findHandlingUnits } from '../infra/handling-unit-repository';
import { findItemCopies } from '../infra/item-copy-repository';
import { findLots } from '../infra/lot-repository';
import {
  findConsumedLines,
  findMovementsOfSameDocuments,
  findMovementsThatMade,
  findProductionEnds,
  type ConsumedLineRow,
  type ProductionMovementRow,
  type TracedLot,
} from '../infra/lot-trace-queries';
import { readInScope, type InventoryReader } from './read-deps';
import { sourceDocumentOf } from './read-movement';

const INPUTS_MAX = inventoryCommandLimits.linesMax;

type TraceLevel = (typeof lotTraceLevels)[number];

interface TracedLine extends ConsumedLineRow {
  readonly level: TraceLevel;
  readonly sourceDocument: ReturnType<typeof sourceDocumentOf>;
}

function atLevel(
  level: TraceLevel,
  lines: readonly ConsumedLineRow[],
  movements: readonly ProductionMovementRow[],
): TracedLine[] {
  const movementById = new Map(movements.map((row) => [row.movementId, row]));
  return lines.map((line) => ({
    ...line,
    level,
    sourceDocument: sourceDocumentOf(requireRow(movementById, line.movementId, 'movement')),
  }));
}

/**
 * The consumed lines, those of the lot's own reports first; one more than the read returns when
 * there are more. The lot itself is left out of the second level: an order that makes a lot and
 * then packs it consumes that lot, which is no input of itself.
 */
async function findTracedLines(tx: AppDatabase, lot: TracedLot): Promise<TracedLine[]> {
  const { outputPlaceIds, consumptionPlaceIds } = await findProductionEnds(tx);
  const bounds = { consumptionPlaceIds, limit: INPUTS_MAX + 1 };
  const making = await findMovementsThatMade(tx, lot, outputPlaceIds);
  const related = await findMovementsOfSameDocuments(tx, making);
  const byReport = await findConsumedLines(tx, { ...bounds, movements: making });
  const byDocument = await findConsumedLines(tx, {
    ...bounds,
    movements: related,
    exceptLotId: lot.id,
  });
  return [
    ...atLevel('by_report', byReport, making),
    ...atLevel('by_source_document', byDocument, related),
  ].slice(0, bounds.limit);
}

/** The row an id names. Every id here comes from a foreign key, so a missing row is a fault. */
function requireRow<Row>(rows: ReadonlyMap<string, Row>, id: string, kind: string): Row {
  const row = rows.get(id);
  if (row === undefined) {
    throw new Error(`The lot trace names ${kind} ${id}, which was not found.`);
  }
  return row;
}

function presentIds(ids: readonly (string | null)[]): string[] {
  return [...new Set(ids.flatMap((id) => (id === null ? [] : [id])))];
}

/** Gives each consumed line its codes: one id-list statement each for items, lots and units. */
async function describeInputs(tx: AppDatabase, lines: readonly TracedLine[]) {
  const items = await findItemCopies(tx, presentIds(lines.map((line) => line.itemId)));
  const lots = await findLots(tx, presentIds(lines.map((line) => line.lotId)));
  const units = await findHandlingUnits(tx, presentIds(lines.map((line) => line.handlingUnitId)));
  return lines.map((line) => ({
    level: line.level,
    movementId: line.movementId,
    sourceDocument: line.sourceDocument,
    item: requireRow(items, line.itemId, 'item'),
    lot: line.lotId === null ? null : requireRow(lots, line.lotId, 'lot'),
    handlingUnit:
      line.handlingUnitId === null ? null : requireRow(units, line.handlingUnitId, 'handling unit'),
    quantity: { value: plainString(parseDecimal(line.quantityValue)), unit: line.quantityUnit },
  }));
}

/**
 * What was consumed to make a lot, one level back (ADR-0028 D8), or null when the lot is not in the
 * caller's tenant. Only movements of the caller's branches are seen.
 */
export async function readLotInputs(
  reader: InventoryReader,
  lotId: string,
): Promise<LotInputs | null> {
  if (!z.uuid().safeParse(lotId).success) {
    return null;
  }
  return readInScope(reader, async (tx) => {
    const lot = (await findLots(tx, [lotId])).get(lotId);
    if (lot === undefined) {
      return null;
    }
    const items = await findItemCopies(tx, [lot.itemId]);
    const lines = await findTracedLines(tx, lot);
    return lotInputsSchema.parse({
      lot: { ...lot, item: requireRow(items, lot.itemId, 'item') },
      inputs: await describeInputs(tx, lines.slice(0, INPUTS_MAX)),
      truncated: lines.length > INPUTS_MAX,
    });
  });
}
