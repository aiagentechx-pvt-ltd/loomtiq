import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import type { EmployeeData, EmployeeOptions } from '@loomtiq/contracts';
import { cancelAccessRequest, requestAccess } from '../application/access-request';
import {
  createEmployee,
  listEmployeeOptions,
  listEmployees,
  readEmployeeByCode,
  setEmployeeStatus,
  updateEmployee,
} from '../application/employee';
import type { WorkforceCaller, WorkforceWriteDeps } from '../application/deps';
import {
  approveSeparation,
  recordSeparation,
  settleFnf,
  updateSeparation,
} from '../application/separation';
import {
  employeeEdit,
  employeeSave,
  employeeStatusEdit,
  employeeView,
  separationApprove,
  separationSave,
} from '../domain/permissions';
import type { WorkforceDeps } from './deps';
import { assertSeparationFilter, redactEmployee, redactList } from './guards';
import { signedIn, type WorkforceRequest } from './request';
import { HR_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('workforce/employees')
export class EmployeeController {
  constructor(@Inject(HR_DEPS) private readonly deps: WorkforceDeps) {}

  @Get()
  @RequirePermission(permissionKey(employeeView))
  async list(@Req() request: WorkforceRequest, @Query() query: unknown) {
    const permissions = signedIn(request).permissions;
    assertSeparationFilter(query, permissions);
    const data = await listEmployees(reader(request, this.deps), query);
    return { data: redactList(data, permissions) };
  }

  @Get('options')
  @RequirePermission(permissionKey(employeeView))
  async options(@Req() request: WorkforceRequest): Promise<{ data: EmployeeOptions }> {
    return { data: await listEmployeeOptions(reader(request, this.deps)) };
  }

  @Get(':code')
  @RequirePermission(permissionKey(employeeView))
  async read(@Req() request: WorkforceRequest, @Param('code') code: string) {
    const data = await readEmployeeByCode(reader(request, this.deps), code);
    if (!data) {
      throw new NotFoundException();
    }
    return { data: redact(data, request) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(employeeSave))
  async create(@Req() request: WorkforceRequest, @Body() body: unknown) {
    return shaped(await createEmployee(writer(request, this.deps), body), request);
  }

  @Patch(':code')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(employeeEdit))
  async update(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await updateEmployee(writer(request, this.deps), code, body), request);
  }

  @Post(':code/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(employeeStatusEdit))
  async status(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await setEmployeeStatus(writer(request, this.deps), code, body), request);
  }

  @Post(':code/separation')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(separationSave))
  async recordSeparation(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await recordSeparation(writer(request, this.deps), code, body), request);
  }

  @Patch(':code/separation')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(separationSave))
  async updateSeparation(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await updateSeparation(writer(request, this.deps), code, body), request);
  }

  @Post(':code/separation/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(separationApprove))
  async approveSeparation(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await approveSeparation(writer(request, this.deps), code, body), request);
  }

  @Post(':code/separation/fnf')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(separationApprove))
  async settleFnf(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await settleFnf(writer(request, this.deps), code, body), request);
  }

  @Post(':code/access-request')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(employeeEdit))
  async requestAccess(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await requestAccess(writer(request, this.deps), code, body), request);
  }

  @Post(':code/access-request/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(employeeEdit))
  async cancelAccessRequest(
    @Req() request: WorkforceRequest,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return shaped(await cancelAccessRequest(writer(request, this.deps), code, body), request);
  }
}

function redact(data: EmployeeData, request: WorkforceRequest): EmployeeData {
  return redactEmployee(data, signedIn(request).permissions);
}

function shaped(result: { data: EmployeeData }, request: WorkforceRequest): { data: EmployeeData } {
  return { data: redact(result.data, request) };
}

function reader(request: WorkforceRequest, deps: WorkforceDeps): WorkforceCaller {
  return {
    db: deps.db,
    auth: signedIn(request).auth,
    resolver: deps.resolver,
    ...(deps.exitPolicy ? { exitPolicy: deps.exitPolicy } : {}),
  };
}

function writer(request: WorkforceRequest, deps: WorkforceDeps): WorkforceWriteDeps {
  const principal = signedIn(request);
  return {
    ...reader(request, deps),
    catalogue: deps.catalogue,
    granted: principal.permissions,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}
