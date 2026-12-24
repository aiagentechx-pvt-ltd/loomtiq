import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError, type WriteFailureBody } from '@loomtiq/write';
import { IntegrationRefusal } from '../application/refusal';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

const REFUSAL_HTTP_STATUS = 422;

function answerOf(failure: WriteError): { status: number; body: WriteFailureBody } {
  if (failure instanceof IntegrationRefusal) {
    return {
      status: REFUSAL_HTTP_STATUS,
      body: { ...failure.toBody(), code: failure.refusalCode, message: failure.contractMessage },
    };
  }
  return { status: failure.status, body: failure.toBody() };
}

/** Answers a coded refusal of this module as 422 with the contract's code. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const { status, body } = answerOf(failure);
    host.switchToHttp().getResponse<Reply>().status(status).json(body);
  }
}
