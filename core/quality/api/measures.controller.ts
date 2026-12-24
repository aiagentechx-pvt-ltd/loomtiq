import { Controller, Get, Inject, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readMeasures } from '../application/read-measures';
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
    const { businessDateOf } = this.deps;
    if (businessDateOf === undefined) {
      throw new Error('The quality measures need the host to wire businessDateOf.');
    }
    // Read before the read's own transaction opens, so that one request never holds two connections.
    const businessDate = await businessDateOf(principal.branchId);
    return { ['data']: await readMeasures(readerOf(principal, this.deps), query, businessDate) };
  }
}
