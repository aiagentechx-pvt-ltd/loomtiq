import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';

/** Maps a WriteError to its HTTP status and stable JSON body. */
@Catch(WriteError)
export class WriteErrorFilter implements ExceptionFilter {
  catch(failure: WriteError, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<{
      status(code: number): { json(body: unknown): void };
    }>();
  }
}
