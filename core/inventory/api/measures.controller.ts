import { Controller, Get, Inject, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { inventoryMeasurePaths } from '@loomtiq/contracts';
import { readCountMeasures } from '../application/read-count-measures';
import { readStockMeasures } from '../application/read-stock-measures';
import { stockCountView, stockView } from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { businessDateOf, readerOf } from './read-session';
import { routeOf, signedInWithBranch, type InventoryRequest } from './request';
import { INVENTORY_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The figures a dashboard shows about the active branch's stock. */
// Bound here, not only globally: another module's global filter would win in the full API.
@UseFilters(new WriteErrorFilter())
@Controller('inventory')
export class MeasuresController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Get(routeOf(inventoryMeasurePaths.stockMeasures))
  @RequirePermission(permissionKey(stockView))
  async stockMeasures(@Req() request: InventoryRequest) {
    const principal = signedInWithBranch(request);
    return {
      ['data']: await readStockMeasures(readerOf(principal, this.deps), principal.branchId),
    };
  }

  @Get(routeOf(inventoryMeasurePaths.countMeasures))
  @RequirePermission(permissionKey(stockCountView))
  async countMeasures(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await businessDateOf(principal, this.deps);
    const { branchId } = principal;
    return {
      ['data']: await readCountMeasures(readerOf(principal, this.deps), {
        branchId,
        businessDate,
        query,
      }),
    };
  }
}
