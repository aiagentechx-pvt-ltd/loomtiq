import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError, type WriteFailureBody } from '@loomtiq/write';
import { ShippingRefusal } from '../application/refusal';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

const REFUSAL_HTTP_STATUS = 422;

/** The status and body of a business refusal: a coded one carries its own code, any other keeps its status. */
export function httpWriteFailure(failure: WriteError): { status: number; body: WriteFailureBody } {
  if (failure instanceof ShippingRefusal) {
    return { status: REFUSAL_HTTP_STATUS, body: failure.toBody() };
  }
  return { status: failure.status, body: failure.toBody() };
}

/** Sends a business refusal as the stable write-error body with its status. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter<WriteError> {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const { status, body } = httpWriteFailure(failure);
    host.switchToHttp().getResponse<Reply>().status(status).json(body);
  }
}
