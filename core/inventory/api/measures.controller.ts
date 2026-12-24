import { Controller, Get, Inject, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { inventoryMeasurePaths } from '@loomtiq/contracts';
import { readStockMeasures } from '../application/read-stock-measures';
import { stockView } from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { readerOf } from './read-session';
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
}
