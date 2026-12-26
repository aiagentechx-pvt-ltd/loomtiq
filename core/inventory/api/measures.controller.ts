import { Controller, Get, Inject, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { inventoryMeasurePaths, stockHealthPaths } from '@loomtiq/contracts';
import { readCountAccuracy } from '../application/read-count-accuracy';
import { readCountMeasures } from '../application/read-count-measures';
import { readIdleStock } from '../application/read-idle-stock';
import { readStockAge } from '../application/read-stock-age';
import { readStockMeasures } from '../application/read-stock-measures';
import { readZoneFill } from '../application/read-zone-fill';
import { stockCountView, stockView } from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { businessDateOf, readerOf, readPortsOf } from './read-session';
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

  @Get(routeOf(stockHealthPaths.stockAge))
  @RequirePermission(permissionKey(stockView))
  async stockAge(@Req() request: InventoryRequest) {
    const principal = signedInWithBranch(request);
    const businessDate = await businessDateOf(principal, this.deps);
    const { branchId } = principal;
    return {
      ['data']: await readStockAge(readerOf(principal, this.deps), readPortsOf(this.deps), {
        branchId,
        businessDate,
      }),
    };
  }

  @Get(routeOf(stockHealthPaths.idleStock))
  @RequirePermission(permissionKey(stockView))
  async idleStock(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await businessDateOf(principal, this.deps);
    const { branchId } = principal;
    return {
      ['data']: await readIdleStock(readerOf(principal, this.deps), readPortsOf(this.deps), {
        branchId,
        businessDate,
        query,
      }),
    };
  }

  @Get(routeOf(stockHealthPaths.zoneFill))
  @RequirePermission(permissionKey(stockView))
  async zoneFill(@Req() request: InventoryRequest) {
    const principal = signedInWithBranch(request);
    const reader = readerOf(principal, this.deps);
    // Not readPortsOf: it leaves the zone ports out, and the zones would lose their order and words.
    return { ['data']: await readZoneFill(reader, this.deps.ports, principal.branchId) };
  }

  @Get(routeOf(stockHealthPaths.countAccuracy))
  @RequirePermission(permissionKey(stockCountView))
  async countAccuracy(@Req() request: InventoryRequest) {
    const principal = signedInWithBranch(request);
    const businessDate = await businessDateOf(principal, this.deps);
    const { branchId } = principal;
    return {
      ['data']: await readCountAccuracy(readerOf(principal, this.deps), { branchId, businessDate }),
    };
  }
}
