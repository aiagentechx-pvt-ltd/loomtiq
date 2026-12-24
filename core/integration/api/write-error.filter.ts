import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError } from '@loomtiq/write';
import { IntegrationRefusal } from '../application/refusal';

const REFUSAL_HTTP_STATUS = 422;

/** Answers a coded refusal of this module as 422. Any other write failure keeps its own status. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const status = failure instanceof IntegrationRefusal ? REFUSAL_HTTP_STATUS : failure.status;
    const reply = host
      .switchToHttp()
      .getResponse<{ status(code: number): { json(body: unknown): void } }>();
    reply.status(status).json(failure.toBody());
  }
}
