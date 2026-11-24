import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError } from '@loomtiq/write';
import { redactConflict } from './guards';
import type { WorkforceRequest } from './request';

@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(error: WriteError, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<WorkforceRequest>();
    const response = http.getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();
    const permissions = request.accessPrincipal?.permissions ?? new Set<string>();
    response.status(error.status).json(redactConflict(error.toBody(), permissions));
  }
}
