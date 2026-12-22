import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { WriteError } from '@loomtiq/write';

/** Sends a refusal as the stable write-error body; a coded labelling refusal carries its own code. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(error: WriteError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();
    response.status(error.status).json(error.toBody());
  }
}
