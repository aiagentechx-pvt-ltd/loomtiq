import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import { packingListErrors } from '@loomtiq/contracts';
import { PurchasingRefusal } from '../application/errors';
import { httpWriteFailure } from './write-error.filter';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

/**
 * Multer turns LIMIT_FILE_SIZE into Nest 413 before the route runs. Map it on the packing-list
 * preview route to the contract refusal the client expects.
 */
@Catch(PayloadTooLargeException)
export class PackingListFileSizeFilter implements ExceptionFilter {
  catch(_failure: PayloadTooLargeException, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Reply>();
    const mapped = httpWriteFailure(
      new PurchasingRefusal(packingListErrors.fileTooLarge, [{ field: 'file' }]),
    );
    reply.status(mapped.status).json(mapped.body);
  }
}
