import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError } from '@loomtiq/write';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

/** Answers a refused write with its status and stable body; a coded refusal carries its own code. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Reply>();
    reply.status(failure.status).json(failure.toBody());
  }
}
