import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  createCostCentre,
  listCostCentres,
  readCostCentre,
  updateCostCentre,
} from '../application/cost-centre';
import type { OrgCaller } from '../application/records';
import type { OrgWriteDeps } from '../application/writes';
import { costCentreEdit, costCentreSave, costCentreView } from '../domain/permissions';
import type { OrgDeps } from './deps';
import { signedIn, type OrgRequest } from './request';
import { ORG_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('master-data/organisation/cost-centres')
export class CostCentreController {
  constructor(@Inject(ORG_DEPS) private readonly deps: OrgDeps) {}

  @Get()
  @RequirePermission(permissionKey(costCentreView))
  async list(@Req() request: OrgRequest, @Query() query: unknown) {
    return { data: await listCostCentres(reader(request, this.deps), query) };
  }

  @Get(':id')
  @RequirePermission(permissionKey(costCentreView))
  async read(
    @Req() request: OrgRequest,
    @Param('id') id: string,
    @Query('asOf') asOf: string | undefined,
  ) {
    return { data: await readCostCentre(reader(request, this.deps), id, asOf) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(costCentreSave))
  create(@Req() request: OrgRequest, @Body() body: unknown) {
    return createCostCentre(writer(request, this.deps), body);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(costCentreEdit))
  update(@Req() request: OrgRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateCostCentre(writer(request, this.deps), id, body);
  }
}

function reader(request: OrgRequest, deps: OrgDeps): OrgCaller {
  return { db: deps.db, auth: signedIn(request).auth, resolver: deps.resolver };
}

function writer(request: OrgRequest, deps: OrgDeps): OrgWriteDeps {
  const principal = signedIn(request);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}
