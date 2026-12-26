import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { requirePort } from '../application/refusal';
import { cancelOrderCommand } from '../application/cancel-order';
import { closeOrderCommand } from '../application/close-order';
import { completeOrderCommand } from '../application/complete-order';
import { readOrder, readOrders } from '../application/read-orders';
import { releaseOrderCommand } from '../application/release-order';
import { saveOrderCommand } from '../application/save-order';
import { orderApprove, orderCancel, orderEdit, orderSave, orderView } from '../domain/permissions';
import { readerOf, writeCallerOf, type ProductionDeps } from './deps';
import { activeBranchOf, type ProductionRequest } from './request';
import { PRODUCTION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Order routes. An order belongs to the active branch of the person, never to one in the request. */
@UseFilters(new WriteErrorFilter())
@Controller('production/orders')
export class OrderController {
  constructor(@Inject(PRODUCTION_DEPS) private readonly deps: ProductionDeps) {}

  @Get()
  @RequirePermission(permissionKey(orderView))
  async list(@Req() request: ProductionRequest, @Query() query: unknown) {
    const reader = readerOf(this.deps, request);
    return { ['data']: await readOrders({ reader, branchId: activeBranchOf(request) }, query) };
  }

  @Get(':orderId')
  @RequirePermission(permissionKey(orderView))
  async detail(@Req() request: ProductionRequest, @Param() params: unknown) {
    const reader = readerOf(this.deps, request);
    return { ['data']: await readOrder({ reader, branchId: activeBranchOf(request) }, params) };
  }

  /** Saves a new draft, or a draft over. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderSave))
  async save(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = saveOrderCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Fixes a draft with its number and its copy of the recipe, and requests its stock. */
  @Post('release')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderApprove))
  async release(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const branchId = activeBranchOf(request);
    const businessDate = await requirePort(ports.businessDateOf, 'businessDateOf')(branchId);
    const command = releaseOrderCommand({ branchId, businessDate, ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Ends the production of an order: its output is in stock and inspected. */
  @Post('complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderEdit))
  async complete(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = completeOrderCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Ends the review of a completed order, and stores its yield and loss. */
  @Post('close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderApprove))
  async close(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = closeOrderCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Withdraws an order that has not started, and frees the stock held for it. */
  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderCancel))
  async cancel(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = cancelOrderCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }
}
