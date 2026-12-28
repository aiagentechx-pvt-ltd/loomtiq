import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import {
  allocationErrors,
  documentNumberErrors,
  entryDecimalsErrors,
  handlingUnitErrors,
  inventoryCommandErrors,
  materialRequestErrors,
  placeRuleErrors,
  shelfLifeErrors,
  stockCountErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import { WriteError, type WriteFailureBody } from '@loomtiq/write';
import { InventoryRefusal } from '../application/line-support';

/** Refusals that are HTTP 422, mapped by code. */
const UNPROCESSABLE_REFUSALS = [
  inventoryCommandErrors.insufficientStock,
  inventoryCommandErrors.routeNotAllowed,
  inventoryCommandErrors.reversalNotAllowed,
  materialRequestErrors.requestNotOpen,
  allocationErrors.reservationNotOpen,
  allocationErrors.issueExceedsReservation,
  allocationErrors.noAllocationPolicy,
  ...Object.values(placeRuleErrors),
  stockCountErrors.stockFrozen,
  stockCountErrors.stateNotAllowed,
  stockCountErrors.scopeOverlap,
  stockCountErrors.placeNotCountable,
  stockCountErrors.scopeEmpty,
  stockCountErrors.scopeTooLarge,
  stockCountErrors.scopeChanged,
  stockCountErrors.linesUncounted,
  stockCountErrors.lineNotOnCount,
  stockCountErrors.posterCounted,
  ...Object.values(trackingErrors),
  ...Object.values(handlingUnitErrors),
  shelfLifeErrors.stockExpired,
  shelfLifeErrors.receiptLifeTooShort,
  documentNumberErrors.numberTaken,
  entryDecimalsErrors.unitNotMapped,
] as const;

/** Inventory command codes that need a fixed HTTP status (design §7 / INV-T28). */
const COMMAND_HTTP_STATUS: Record<string, number> = {
  ...Object.fromEntries(UNPROCESSABLE_REFUSALS.map((refusal) => [refusal.code, 422])),
  [inventoryCommandErrors.idempotencyConflict.code]: 409,
};

const REFUSAL_HTTP_MESSAGE: Record<string, string> = Object.fromEntries(
  UNPROCESSABLE_REFUSALS.map((refusal) => [refusal.code, refusal.message]),
);

/**
 * Maps a WriteError to the HTTP status and body the client sees.
 * Coded inventory refusals carry `refusalCode`; the filter maps the 422
 * codes by that code alone (never by English text). A host uses it to give a refusal of a nested
 * inventory command the same answer on another module's route.
 */
export function httpWriteFailure(failure: WriteError): {
  status: number;
  body: WriteFailureBody;
} {
  if (failure.code in COMMAND_HTTP_STATUS) {
    return { status: COMMAND_HTTP_STATUS[failure.code] ?? failure.status, body: failure.toBody() };
  }
  if (failure instanceof InventoryRefusal) {
    const status = COMMAND_HTTP_STATUS[failure.refusalCode];
    const message = REFUSAL_HTTP_MESSAGE[failure.refusalCode];
    if (status !== undefined && message !== undefined) {
      return {
        status,
        body: { ...failure.toBody(), code: failure.refusalCode, message },
      };
    }
  }
  return { status: failure.status, body: failure.toBody() };
}

/** Maps a WriteError to its HTTP status and stable JSON body. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<{
      status(code: number): { json(body: unknown): void };
    }>();
    const mapped = httpWriteFailure(failure);
    reply.status(mapped.status).json(mapped.body);
  }
}
