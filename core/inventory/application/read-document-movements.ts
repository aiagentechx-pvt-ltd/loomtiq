import type { Quantity } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { virtualLocationTypes } from '../domain/location-type';
import type { MovementLineEnd, MovementLineRow } from '../infra/movement-line-lookups';
import { findLinesOfMovements, findMovementsOfDocument } from '../infra/movement-queries';
import type { InventoryReadPorts } from './read-deps';
import { quantityIn, unitCodesOf } from './read-quantities';

const virtualTypes = new Set<string>(virtualLocationTypes);

/** What a line did to stock: made it, used it up, or neither (a move, a receipt, a shipment). */
type LineEffect = 'consumed' | 'produced' | 'other';

export interface DocumentMovementLine {
  readonly lineId: string;
  readonly lineNumber: number;
  /** On a reversal, the effect it undoes: subtract the line from a total (see `reversalOf`). */
  readonly effect: LineEffect;
  readonly item: { readonly id: string; readonly code: string; readonly name: string };
  readonly variant: { readonly id: string; readonly code: string; readonly label: string } | null;
  /** The key that lost or gained the stock (`stockEndOf`). */
  readonly stockKeyId: string;
  readonly lotId: string | null;
  readonly quantity: Quantity;
  readonly baseQuantity: Quantity;
}

export interface DocumentMovement {
  readonly movementId: string;
  readonly movementType: string;
  readonly postedAt: string;
  readonly businessDate: string;
  /** Set on a reversal: its lines take away what the lines of that movement did. */
  readonly reversalOf: string | null;
  readonly lines: readonly DocumentMovementLine[];
}

const isVirtual = (end: MovementLineEnd) => virtualTypes.has(end.locationType);

/** The place decides, not the movement type, so a reversal's line has the effect it undoes. */
function effectOf({ fromEnd, toEnd }: MovementLineRow): LineEffect {
  const placeTypes = [fromEnd.locationType, toEnd.locationType];
  if (placeTypes.includes('production_output')) {
    return 'produced';
  }
  return placeTypes.includes('consumption') ? 'consumed' : 'other';
}

/**
 * The end that lost or gained the stock. A move between two places names the one it left, so the
 * reversal of such a move names the other one.
 */
export function stockEndOf({ fromEnd, toEnd }: MovementLineRow): MovementLineEnd {
  return isVirtual(fromEnd) ? toEnd : fromEnd;
}

function documentLineOf(
  line: MovementLineRow,
  codes: ReadonlyMap<string, string>,
): DocumentMovementLine {
  const stockEnd = stockEndOf(line);
  return {
    lineId: line.lineId,
    lineNumber: line.lineNumber,
    effect: effectOf(line),
    item: { id: line.itemId, code: line.itemCode, name: line.itemName },
    variant: line.variant,
    stockKeyId: stockEnd.stockKeyId,
    lotId: stockEnd.lotId,
    quantity: { value: plainString(parseDecimal(line.quantityValue)), unit: line.quantityUnit },
    baseQuantity: quantityIn(codes, line.baseUnitId, line.baseQuantity),
  };
}

export function linesByMovement(lines: readonly MovementLineRow[]): Map<string, MovementLineRow[]> {
  const byMovement = new Map<string, MovementLineRow[]>();
  for (const line of lines) {
    const linesOfMovement = byMovement.get(line.movementId) ?? [];
    linesOfMovement.push(line);
    byMovement.set(line.movementId, linesOfMovement);
  }
  return byMovement;
}

/**
 * Every movement posted against a document, oldest first, for the module that owns the document
 * (ADR-0039 D6), in that module's transaction. It sees the caller's branches only, as every read
 * does. A total must never miss a line, so all of them are read, however many there are.
 */
export async function readDocumentMovements(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  document: { readonly type: string; readonly id: string },
): Promise<DocumentMovement[]> {
  const headers = await findMovementsOfDocument(tx, document);
  const lines = await findLinesOfMovements(
    tx,
    headers.map((header) => header.movementId),
  );
  const codes = await unitCodesOf(tx, ports, lines);
  const byMovement = linesByMovement(lines);
  return headers.map((header) => ({
    movementId: header.movementId,
    movementType: header.movementType,
    postedAt: header.postedAt.toISOString(),
    businessDate: header.businessDate,
    reversalOf: header.reversalOf,
    lines: (byMovement.get(header.movementId) ?? []).map((line) => documentLineOf(line, codes)),
  }));
}
