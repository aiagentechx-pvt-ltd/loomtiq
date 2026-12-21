import {
  Body,
  Controller,
  Get,
  Header,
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
import { AuthError, AuthErrorCode, permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  createRole,
  createUser,
  deactivateRole,
  deactivateUser,
  getRole,
  getUser,
  listAccessRequests,
  listPermissionCatalogue,
  listRoleHolders,
  listRoleDirectory,
  listUserDirectory,
  reactivateRole,
  reactivateUser,
  resetUserPassword,
  setDefaultBranch,
  updateRole,
  updateUser,
  type AdminDeps,
  type AdminPrincipal,
} from '../application/admin';
import { fulfilAccessRequest } from '../application/fulfil';
import {
  rolesEdit,
  rolesSave,
  rolesView,
  usersEdit,
  usersSave,
  usersView,
} from '../domain/permissions';
import type { AccessPrincipal } from '../application/principal';
import { WriteErrorFilter } from './write-error.filter';

export const ADMIN_DEPS = Symbol('ADMIN_DEPS');

export interface AdminRequest {
  accessPrincipal?: AccessPrincipal;
}

@UseFilters(new WriteErrorFilter())
@Controller('access')
export class AdminController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Get('permissions')
  @RequirePermission(permissionKey(rolesView))
  permissions(@Req() request: AdminRequest) {
    return listPermissionCatalogue(this.deps, principal(request));
  }

  @Get('users')
  @RequirePermission(permissionKey(usersView))
  users(@Req() request: AdminRequest, @Query() query: Record<string, unknown>) {
    return listUserDirectory(this.deps, principal(request), query);
  }

  @Post('users')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(permissionKey(usersSave))
  createUser(@Req() request: AdminRequest, @Body() body: unknown) {
    return createUser(this.deps, principal(request), body);
  }

  @Get('users/:id')
  @RequirePermission(permissionKey(usersView))
  user(@Req() request: AdminRequest, @Param('id') id: string) {
    return getUser(this.deps, principal(request), id);
  }

  @Patch('users/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(usersEdit))
  updateUser(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateUser(this.deps, principal(request), id, body);
  }

  @Post('users/:id/deactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(usersEdit))
  deactivateUser(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return deactivateUser(this.deps, principal(request), id, body);
  }

  @Post('users/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(usersEdit))
  reactivateUser(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return reactivateUser(this.deps, principal(request), id, body);
  }

  @Post('users/:id/reset-password')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(permissionKey(usersEdit))
  resetPassword(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return resetUserPassword(this.deps, principal(request), id, body);
  }

  @Patch('users/:id/default-branch')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(usersEdit))
  defaultBranch(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return setDefaultBranch(this.deps, principal(request), id, body);
  }

  @Get('access-requests')
  @RequirePermission(permissionKey(usersView))
  accessRequests(@Req() request: AdminRequest, @Query() query: Record<string, unknown>) {
    return listAccessRequests(this.deps, principal(request), query);
  }

  @Post('access-requests/:id/fulfil')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(permissionKey(usersSave))
  fulfilAccessRequest(
    @Req() request: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return fulfilAccessRequest(this.deps, principal(request), id, body);
  }

  @Get('roles')
  @RequirePermission(permissionKey(rolesView))
  roles(@Req() request: AdminRequest, @Query() query: Record<string, unknown>) {
    return listRoleDirectory(this.deps, principal(request), query);
  }

  @Post('roles')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(rolesSave))
  createRole(@Req() request: AdminRequest, @Body() body: unknown) {
    return createRole(this.deps, principal(request), body);
  }

  @Get('roles/:id')
  @RequirePermission(permissionKey(rolesView))
  role(@Req() request: AdminRequest, @Param('id') id: string) {
    return getRole(this.deps, principal(request), id);
  }

  @Get('roles/:id/people')
  @RequirePermission(permissionKey(usersView))
  rolePeople(@Req() request: AdminRequest, @Param('id') id: string) {
    return listRoleHolders(this.deps, principal(request), id);
  }

  @Patch('roles/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(rolesEdit))
  updateRole(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateRole(this.deps, principal(request), id, body);
  }

  @Post('roles/:id/deactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(rolesEdit))
  deactivateRole(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return deactivateRole(this.deps, principal(request), id, body);
  }

  @Post('roles/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(rolesEdit))
  reactivateRole(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return reactivateRole(this.deps, principal(request), id, body);
  }
}

export function principal(request: AdminRequest, permission = 'access.users.view'): AdminPrincipal {
  const signedIn = request.accessPrincipal;
  if (!signedIn?.auth || !signedIn.scope) {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${permission}.`);
  }
  return {
    loginId: signedIn.loginId,
    permissions: signedIn.permissions,
    auth: signedIn.auth,
    scope: signedIn.scope,
    activeBranchId: signedIn.activeBranchId,
  };
}
