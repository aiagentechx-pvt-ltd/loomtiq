import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError } from '@loomtiq/write';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

/** Sends a business refusal as the stable write-error body with its status. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Reply>();
    reply.status(failure.status).json(failure.toBody());
  }
}
