import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import { EntitlementError } from '@loomtiq/entitlements';
import { ModuleNotInPlanError } from '../application/module-plan';

/**
 * A refused reservation reaches the client as 409 with its code, never as a 500. A module outside
 * the plan is the same family and answers 403 `ENT-003`.
 */
@Catch(EntitlementError, ModuleNotInPlanError)
export class EntitlementErrorFilter implements ExceptionFilter {
  catch(error: EntitlementError | ModuleNotInPlanError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();
    response.status(error.status).json(error.toBody());
  }
}
