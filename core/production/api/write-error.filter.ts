import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { replyWithWriteError, WriteError } from '@loomtiq/write';

/** Sends a refusal as the stable write-error body; a coded production refusal carries its own code. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(error: WriteError, host: ArgumentsHost): void {
    replyWithWriteError(error, host.switchToHttp().getResponse());
  }
}
