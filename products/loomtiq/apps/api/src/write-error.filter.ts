import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { replyWithWriteError, WriteError } from '@loomtiq/write';

/** Shared Nest filter for `@loomtiq/write` failures in this host. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(error: WriteError, host: ArgumentsHost): void {
    replyWithWriteError(error, host.switchToHttp().getResponse());
  }
}
