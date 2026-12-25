import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import { replyWithWriteError } from '@loomtiq/write';
import { fileTooLarge } from '../application/item-import-refusal';

/** The upload stops at the size limit before the route runs. This gives it the import's own refusal. */
@Catch(PayloadTooLargeException)
export class ImportFileSizeFilter implements ExceptionFilter {
  catch(_failure: PayloadTooLargeException, host: ArgumentsHost): void {
    replyWithWriteError(fileTooLarge(), host.switchToHttp().getResponse());
  }
}
