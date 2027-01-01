import { movementLineSchema, movementSummarySchema } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { z } from 'zod';
import { findHandlingUnits } from '../infra/handling-unit-repository';
import { findLots } from '../infra/lot-repository';
import type { MovementLineRow } from '../infra/movement-line-lookups';
import { findLinesOfMovements, findMovementsOfDocument } from '../infra/movement-queries';
import { presentIds } from './present-ids';
import type { InventoryReadPorts } from './read-deps';
import { linesByMovement, stockEndOf } from './read-document-movements';
import { movementSummaryOf } from './read-movement';
import { quantityIn, unitCodesOf } from './read-quantities';

const stockRefSchema = z.object({ id: z.uuid(), code: z.string() });

const describedLineSchema = movementLineSchema
  .pick({ lineId: true, item: true, variant: true, from: true, to: true, baseQuantity: true })
  .extend({
    /** The lot and the handling unit of the stock key that `readDocumentMovements` names. */
    lot: stockRefSchema.nullable(),
    handlingUnit: stockRefSchema.nullable(),
  });

const describedMovementsSchema = z.array(
  movementSummarySchema.extend({ lines: z.array(describedLineSchema) }),
);

export type DescribedMovement = z.infer<typeof describedMovementsSchema>[number];

type StockRef = z.infer<typeof stockRefSchema>;

type RefsById = ReadonlyMap<string, StockRef>;

function refOf(
  { lineId }: MovementLineRow,
  id: string | null,
  { kind, stored }: { readonly kind: string; readonly stored: RefsById },
): StockRef | null {
  if (id === null) {
    return null;
  }
  const found = stored.get(id);
  if (found === undefined) {
    throw new Error(`Movement line ${lineId} names ${kind} ${id}, which was not found.`);
  }
  return { id, code: found.code };
}

/** How a line is described: one id-list statement each for units of measure, lots and handling units. */
async function lineDescriberOf(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  lines: readonly MovementLineRow[],
) {
  const stockEnds = lines.map(stockEndOf);
  const unitCodes = await unitCodesOf(tx, ports, lines);
  const lots = await findLots(tx, presentIds(stockEnds.map(({ lotId }) => lotId)));
  const handlingUnits = await findHandlingUnits(
    tx,
    presentIds(stockEnds.map(({ handlingUnitId }) => handlingUnitId)),
  );
  return (line: MovementLineRow) => {
    const { lotId, handlingUnitId } = stockEndOf(line);
    return {
      lineId: line.lineId,
      item: { id: line.itemId, code: line.itemCode, name: line.itemName },
      variant: line.variant,
      from: line.from,
      to: line.to,
      baseQuantity: quantityIn(unitCodes, line.baseUnitId, line.baseQuantity),
      lot: refOf(line, lotId, { kind: 'lot', stored: lots }),
      handlingUnit: refOf(line, handlingUnitId, { kind: 'handling unit', stored: handlingUnits }),
    };
  };
}

/**
 * Every movement posted against a document as a person reads it: who posted it and why, and for
 * each line the places, the lot and the handling unit by code. Oldest first and without a limit,
 * for the module that owns the document, in that module's transaction. It sees the caller's
 * branches only. A command that needs totals calls the lighter `readDocumentMovements`.
 */
export async function describeDocumentMovements(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  document: { readonly type: string; readonly id: string },
): Promise<DescribedMovement[]> {
  const headers = await findMovementsOfDocument(tx, document);
  const lines = await findLinesOfMovements(
    tx,
    headers.map((header) => header.movementId),
  );
  const describeLine = await lineDescriberOf(tx, ports, lines);
  const byMovement = linesByMovement(lines);
  return describedMovementsSchema.parse(
    headers.map((header) => {
      const linesOfMovement = byMovement.get(header.movementId) ?? [];
      return {
        // No directory here: the document's page keeps the name stored on the movement.
        ...movementSummaryOf(header, linesOfMovement.length, new Map()),
        lines: linesOfMovement.map(describeLine),
      };
    }),
  );
}
