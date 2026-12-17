import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { z } from 'zod';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { cancelStockCountCommand } from '../application/cancel-stock-count';
import { finishCountingCommand } from '../application/finish-counting';
import { openStockCountCommand } from '../application/open-stock-count';
import { postStockCountCommand } from '../application/post-stock-count';
import { recordCountedQuantitiesCommand } from '../application/record-counted-quantities';
import {
  readStockCountReview,
  readStockCountSheet,
  readStockCounts,
} from '../application/read-stock-counts';
import {
  stockCountApprove,
  stockCountCancel,
  stockCountEdit,
  stockCountSave,
  stockCountView,
} from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { readerOf, readPortsOf } from './read-session';
import { signedInWithBranch, type InventoryRequest } from './request';
import { INVENTORY_DEPS } from './tokens';
import { writeCaller, writePorts } from './write-session';
import { WriteErrorFilter } from './write-error.filter';

function requireStockCountId(stockCountId: string): string {
  if (!z.uuid().safeParse(stockCountId).success) {
    throw new NotFoundException();
  }
  return stockCountId;
}

/** Stock count routes under `/inventory/stock-counts/…`. */
// Bound here, not only globally: in the full API every module registers a global
// WriteError filter and another module's wins, which would hide inventory's refusal codes.
@UseFilters(new WriteErrorFilter())
@Controller('inventory/stock-counts')
export class StockCountController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(stockCountSave))
  async open(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      openStockCountCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('record')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(stockCountEdit))
  async record(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      recordCountedQuantitiesCommand({
        branchId: principal.branchId,
        ports: writePorts(this.deps),
      }),
      body,
    );
  }

  @Post('finish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(stockCountEdit))
  async finish(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      finishCountingCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('post')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(stockCountApprove))
  async post(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      postStockCountCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(stockCountCancel))
  async cancel(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      cancelStockCountCommand({ branchId: principal.branchId }),
      body,
    );
  }

  @Get()
  @RequirePermission(permissionKey(stockCountView))
  async list(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    return { ['data']: await readStockCounts(readerOf(principal, this.deps), query) };
  }

  @Get(':stockCountId/sheet')
  @RequirePermission(permissionKey(stockCountView))
  async sheet(@Req() request: InventoryRequest, @Param('stockCountId') stockCountId: string) {
    const principal = signedInWithBranch(request);
    const found = await readStockCountSheet(
      readerOf(principal, this.deps),
      readPortsOf(this.deps),
      requireStockCountId(stockCountId),
    );
    if (found === null) {
      throw new NotFoundException();
    }
    return { ['data']: found };
  }

  @Get(':stockCountId/review')
  @RequirePermission(permissionKey(stockCountApprove))
  async review(@Req() request: InventoryRequest, @Param('stockCountId') stockCountId: string) {
    const principal = signedInWithBranch(request);
    const found = await readStockCountReview(
      readerOf(principal, this.deps),
      readPortsOf(this.deps),
      requireStockCountId(stockCountId),
    );
    if (found === null) {
      throw new NotFoundException();
    }
    return { ['data']: found };
  }
}
