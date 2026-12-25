import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { dispenseCommand } from '../application/dispense';
import { requirePort } from '../application/refusal';
import { dispensingSave } from '../domain/permissions';
import { writeCallerOf, type ProductionDeps } from './deps';
import { activeBranchOf, type ProductionRequest } from './request';
import { PRODUCTION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** What is done against a released order where it is made. The branch is the active one of the person. */
@UseFilters(new WriteErrorFilter())
@Controller('production/orders')
export class FloorController {
  constructor(@Inject(PRODUCTION_DEPS) private readonly deps: ProductionDeps) {}

  /** Consumes a weighed or counted quantity against one line. */
  @Post('dispense')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispensingSave))
  async dispense(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const branchId = activeBranchOf(request);
    const today = await requirePort(ports.businessDateOf, 'businessDateOf')(branchId);
    const command = dispenseCommand({ branchId, today, ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }
}
