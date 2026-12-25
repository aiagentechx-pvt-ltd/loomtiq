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
import { saveOrderCommand } from '../application/save-order';
import { orderSave } from '../domain/permissions';
import { writeCallerOf, type ProductionDeps } from './deps';
import { activeBranchOf, type ProductionRequest } from './request';
import { PRODUCTION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Order routes. An order belongs to the active branch of the person, never to one in the request. */
@UseFilters(new WriteErrorFilter())
@Controller('production/orders')
export class OrderController {
  constructor(@Inject(PRODUCTION_DEPS) private readonly deps: ProductionDeps) {}

  /** Saves a new draft, or a draft over. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderSave))
  async save(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = saveOrderCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }
}
