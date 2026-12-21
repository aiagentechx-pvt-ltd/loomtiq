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
import { companyEdit, companySave, companyView } from '../domain/permissions';
import {
  createCompany,
  listCompanies,
  readCompanyByCode,
  readCompanyWhereUsed,
  setCompanyStatus,
  updateCompany,
} from '../application/company';
import type { OrgCaller } from '../application/records';
import type { OrgWriteDeps } from '../application/writes';
import type { OrgDeps } from './deps';
import { ORG_DEPS } from './tokens';
import { signedIn, type OrgRequest } from './request';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('master-data/organisation/companies')
export class CompanyController {
  constructor(@Inject(ORG_DEPS) private readonly deps: OrgDeps) {}

  @Get()
  @RequirePermission(permissionKey(companyView))
  async list(@Req() request: OrgRequest, @Query() query: unknown) {
    return { data: await listCompanies(reader(request, this.deps), query) };
  }

  @Get(':code/where-used')
  @RequirePermission(permissionKey(companyView))
  async whereUsed(@Req() request: OrgRequest, @Param('code') code: string) {
    return { data: await readCompanyWhereUsed(reader(request, this.deps), code) };
  }

  @Get(':code')
  @RequirePermission(permissionKey(companyView))
  async read(@Req() request: OrgRequest, @Param('code') code: string) {
    return { data: await readCompanyByCode(reader(request, this.deps), code) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(companySave))
  create(@Req() request: OrgRequest, @Body() body: unknown) {
    return createCompany(writer(request, this.deps), body);
  }

  @Patch(':code')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(companyEdit))
  update(@Req() request: OrgRequest, @Param('code') code: string, @Body() body: unknown) {
    return updateCompany(writer(request, this.deps), code, body);
  }

  @Post(':code/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(companyEdit))
  status(@Req() request: OrgRequest, @Param('code') code: string, @Body() body: unknown) {
    return setCompanyStatus(writer(request, this.deps), code, body);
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
