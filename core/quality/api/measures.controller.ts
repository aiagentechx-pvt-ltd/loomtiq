import { Controller, Get, Inject, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readMeasures } from '../application/read-measures';
import { readQualityTrend } from '../application/read-quality-trend';
import { readSupplierQuality } from '../application/read-supplier-quality';
import { requestView } from '../domain/permissions';
import type { QualityDeps } from './deps';
import { readerOf } from './read-session';
import { signedInWithBranch, type QualityRequest } from './request';
import { QUALITY_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The figures a dashboard shows about the active branch's inspections. */
@UseFilters(new WriteErrorFilter())
@Controller('quality')
export class MeasuresController {
  constructor(@Inject(QUALITY_DEPS) private readonly deps: QualityDeps) {}

  @Get('measures')
  @RequirePermission(permissionKey(requestView))
  async measures(@Req() request: QualityRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await this.businessDateOf(principal.branchId);
    return { ['data']: await readMeasures(readerOf(principal, this.deps), query, businessDate) };
  }

  @Get('quality-trend')
  @RequirePermission(permissionKey(requestView))
  async qualityTrend(@Req() request: QualityRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await this.businessDateOf(principal.branchId);
    return {
      ['data']: await readQualityTrend(readerOf(principal, this.deps), query, businessDate),
    };
  }

  @Get('supplier-quality')
  @RequirePermission(permissionKey(requestView))
  async supplierQuality(@Req() request: QualityRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await this.businessDateOf(principal.branchId);
    const reader = readerOf(principal, this.deps);
    return { ['data']: await readSupplierQuality(reader, query, businessDate) };
  }

  /** Read before the read's own transaction opens, so that one request never holds two connections. */
  private businessDateOf(branchId: string): Promise<string> {
    const { businessDateOf } = this.deps;
    if (businessDateOf === undefined) {
      throw new Error('The quality measures need the host to wire businessDateOf.');
    }
    return businessDateOf(branchId);
  }
}
