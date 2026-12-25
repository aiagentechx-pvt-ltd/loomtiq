import { inventoryCommandLimits, type Quantity } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { virtualLocationTypes } from '../domain/location-type';
import type { MovementLineEnd, MovementLineRow } from '../infra/movement-line-lookups';
import { findLinesOfMovements, findMovementsOfDocument } from '../infra/movement-queries';
import { refuse } from './line-support';
import type { InventoryReadPorts } from './read-deps';
import { quantityIn, unitCodesOf } from './read-quantities';

const LINES_MAX = inventoryCommandLimits.linesMax;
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
  /**
   * The key that lost or gained the stock. A move between two places names the one it left, so the
   * reversal of such a move names the other one.
   */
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

function documentLineOf(
  line: MovementLineRow,
  codes: ReadonlyMap<string, string>,
): DocumentMovementLine {
  const stockEnd = isVirtual(line.fromEnd) ? line.toEnd : line.fromEnd;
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

/**
 * Every movement posted against a document, oldest first, for the module that owns the document
 * (ADR-0039 D6), in that module's transaction. It sees the caller's branches only, as every read
 * does. A total must never miss a line, so a document with too many lines is refused, not cut short.
 */
export async function readDocumentMovements(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  document: { readonly type: string; readonly id: string },
): Promise<DocumentMovement[]> {
  // Every movement has a line, so a list of movements cut short always fails the check on lines.
  const headers = await findMovementsOfDocument(tx, document, LINES_MAX + 1);
  const lines = await findLinesOfMovements(
    tx,
    headers.map((header) => header.movementId),
    LINES_MAX + 1,
  );
  if (lines.length > LINES_MAX) {
    refuse(
      'sourceDocument',
      `The document has more than ${LINES_MAX} movement lines, too many to read at once.`,
      `${document.type} ${document.id}`,
    );
  }
  const codes = await unitCodesOf(tx, ports, lines);
  return headers.map((header) => ({
    movementId: header.movementId,
    movementType: header.movementType,
    postedAt: header.postedAt.toISOString(),
    businessDate: header.businessDate,
    reversalOf: header.reversalOf,
    lines: lines
      .filter((line) => line.movementId === header.movementId)
      .map((line) => documentLineOf(line, codes)),
  }));
}
