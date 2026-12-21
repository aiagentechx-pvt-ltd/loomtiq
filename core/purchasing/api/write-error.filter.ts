import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { supplierPortalErrors } from '@loomtiq/contracts';
import { WriteError, type WriteFailureBody } from '@loomtiq/write';
import { PurchasingRefusal } from '../application/errors';

interface Reply {
  status(code: number): { json(body: unknown): void };
}

const REFUSAL_HTTP_STATUS = 422;
const FORBIDDEN_HTTP_STATUS = 403;

/** The status and body of a business refusal: a coded one carries its own code, a plain one keeps `WRITE-001`. */
export function httpWriteFailure(failure: WriteError): { status: number; body: WriteFailureBody } {
  if (failure instanceof PurchasingRefusal) {
    return {
      status:
        failure.refusalCode === supplierPortalErrors.notASupplierUser.code
          ? FORBIDDEN_HTTP_STATUS
          : REFUSAL_HTTP_STATUS,
      body: { ...failure.toBody(), code: failure.refusalCode, message: failure.contractMessage },
    };
  }
  return { status: failure.status, body: failure.toBody() };
}

/** Sends a business refusal as the stable write-error body with its status. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Reply>();
    const mapped = httpWriteFailure(failure);
    reply.status(mapped.status).json(mapped.body);
  }
}
