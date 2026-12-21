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
import type { OrgCaller } from '../application/records';
import {
  createUnit,
  moveUnit,
  readUnitDetail,
  readUnitTree,
  setUnitInactive,
} from '../application/unit';
import { listUnitParentOptions } from '../application/unit-parent-options';
import type { OrgWriteDeps } from '../application/writes';
import { orgUnitEdit, orgUnitSave, orgUnitView } from '../domain/permissions';
import type { OrgDeps } from './deps';
import { signedIn, type OrgRequest } from './request';
import { ORG_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('master-data/organisation/units')
export class UnitController {
  constructor(@Inject(ORG_DEPS) private readonly deps: OrgDeps) {}

  @Get()
  @RequirePermission(permissionKey(orgUnitView))
  async tree(@Req() request: OrgRequest, @Query() query: unknown) {
    return { data: await readUnitTree(reader(request, this.deps), query) };
  }

  @Get('parent-options')
  @RequirePermission(permissionKey(orgUnitView))
  async parentOptions(@Req() request: OrgRequest, @Query() query: unknown) {
    return { data: await listUnitParentOptions(reader(request, this.deps), query) };
  }

  @Get(':id')
  @RequirePermission(permissionKey(orgUnitView))
  async read(
    @Req() request: OrgRequest,
    @Param('id') id: string,
    @Query('asOf') asOf: string | undefined,
  ) {
    return { data: await readUnitDetail(reader(request, this.deps), id, asOf) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orgUnitSave))
  create(@Req() request: OrgRequest, @Body() body: unknown) {
    return createUnit(writer(request, this.deps), body);
  }

  @Post(':id/move')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orgUnitEdit))
  move(@Req() request: OrgRequest, @Param('id') id: string, @Body() body: unknown) {
    return moveUnit(writer(request, this.deps), id, body);
  }

  @Post(':id/inactive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orgUnitEdit))
  inactive(@Req() request: OrgRequest, @Param('id') id: string, @Body() body: unknown) {
    return setUnitInactive(writer(request, this.deps), id, body);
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
    ...(deps.sites ? { sites: deps.sites } : {}),
    auth: principal.auth,
    granted: principal.permissions,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}
