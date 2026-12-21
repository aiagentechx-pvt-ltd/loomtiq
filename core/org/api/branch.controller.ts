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
  createBranch,
  listBranches,
  listBranchCompanyOptions,
  moveBranch,
  readBranchByCode,
  setBranchStatus,
  updateBranch,
} from '../application/branch';
import type { OrgCaller } from '../application/records';
import type { OrgWriteDeps } from '../application/writes';
import { branchEdit, branchSave, branchView } from '../domain/permissions';
import type { OrgDeps } from './deps';
import { signedIn, type OrgRequest } from './request';
import { ORG_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('master-data/organisation/branches')
export class BranchController {
  constructor(@Inject(ORG_DEPS) private readonly deps: OrgDeps) {}

  @Get()
  @RequirePermission(permissionKey(branchView))
  async list(@Req() request: OrgRequest, @Query() query: unknown) {
    return { data: await listBranches(reader(request, this.deps), query) };
  }

  @Get('company-options')
  @RequirePermission(permissionKey(branchView))
  async companyOptions(@Req() request: OrgRequest) {
    return { data: await listBranchCompanyOptions(reader(request, this.deps)) };
  }

  @Get(':code')
  @RequirePermission(permissionKey(branchView))
  async read(@Req() request: OrgRequest, @Param('code') code: string) {
    return { data: await readBranchByCode(reader(request, this.deps), code) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(branchSave))
  create(@Req() request: OrgRequest, @Body() body: unknown) {
    return createBranch(writer(request, this.deps), body);
  }

  @Patch(':code')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(branchEdit))
  update(@Req() request: OrgRequest, @Param('code') code: string, @Body() body: unknown) {
    return updateBranch(writer(request, this.deps), code, body);
  }

  @Post(':code/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(branchEdit))
  status(@Req() request: OrgRequest, @Param('code') code: string, @Body() body: unknown) {
    return setBranchStatus(writer(request, this.deps), code, body);
  }

  @Post(':code/move')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(branchEdit))
  relocate(@Req() request: OrgRequest, @Param('code') code: string, @Body() body: unknown) {
    return moveBranch(writer(request, this.deps), code, body);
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
