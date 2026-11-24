import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError } from '@loomtiq/write';

/** Shared Nest filter for `@loomtiq/write` failures in this host. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(error: WriteError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();
    response.status(error.status).json(error.toBody());
  }
}
