import { Controller, Get, Inject, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readArrivalPackages } from '../application/read-arrival-packages';
import { readReceivingMeasures } from '../application/read-receiving-measures';
import { expectedReceiptView } from '../domain/permissions';
import { reader } from './controller-support';
import type { PurchasingDeps } from './deps';
import type { PurchasingRequest } from './request';
import { PURCHASING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The figures the dashboards show; none of them is stored. */
@Controller('purchasing')
@UseFilters(new WriteErrorFilter())
export class MeasuresController {
  constructor(@Inject(PURCHASING_DEPS) private readonly deps: PurchasingDeps) {}

  @Get('receiving-measures')
  @RequirePermission(permissionKey(expectedReceiptView))
  async receivingMeasures(@Req() request: PurchasingRequest, @Query() query: unknown) {
    return { ['data']: await readReceivingMeasures(reader(request, this.deps), query) };
  }

  @Get('arrival-packages')
  @RequirePermission(permissionKey(expectedReceiptView))
  async arrivalPackages(@Req() request: PurchasingRequest) {
    return { ['data']: await readArrivalPackages(reader(request, this.deps)) };
  }
}
