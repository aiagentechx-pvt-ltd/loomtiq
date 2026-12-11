import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import { orderImportErrors, packingListErrors } from '@loomtiq/contracts';
import { PurchasingRefusal } from '../application/errors';
import { httpWriteFailure } from './write-error.filter';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

type FileTooLargeError =
  typeof packingListErrors.fileTooLarge | typeof orderImportErrors.fileTooLarge;

/**
 * Multer turns LIMIT_FILE_SIZE into Nest 413 before the route runs. Map it to the contract
 * refusal the client expects for that upload route.
 */
@Catch(PayloadTooLargeException)
export class ImportFileSizeFilter implements ExceptionFilter {
  constructor(private readonly error: FileTooLargeError) {}

  catch(_failure: PayloadTooLargeException, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Reply>();
    const mapped = httpWriteFailure(new PurchasingRefusal(this.error, [{ field: 'file' }]));
    reply.status(mapped.status).json(mapped.body);
  }
}
