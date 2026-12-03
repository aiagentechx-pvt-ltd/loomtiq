import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { inventoryCommandErrors } from '@loomtiq/contracts';
import { WriteError, type WriteFailureBody } from '@loomtiq/write';

/** Inventory command codes that need a fixed HTTP status (design §7 / INV-T28). */
const COMMAND_HTTP_STATUS: Record<string, number> = {
  [inventoryCommandErrors.insufficientStock.code]: 422,
  [inventoryCommandErrors.routeNotAllowed.code]: 422,
  [inventoryCommandErrors.reversalNotAllowed.code]: 422,
  [inventoryCommandErrors.idempotencyConflict.code]: 409,
};


/**
 * Maps a WriteError to the HTTP status and body the client sees.
 */
export function httpWriteFailure(failure: WriteError): {
  status: number;
  body: WriteFailureBody;
} {
  if (failure.code in COMMAND_HTTP_STATUS) {
    return { status: COMMAND_HTTP_STATUS[failure.code] ?? failure.status, body: failure.toBody() };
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
