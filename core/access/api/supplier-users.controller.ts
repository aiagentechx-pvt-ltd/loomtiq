import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import type { AdminDeps } from '../application/admin';
import { inviteSupplierUser } from '../application/supplier-users';
import { supplierUsersSave } from '../domain/permissions';
import { ADMIN_DEPS, principal, type AdminRequest } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

const SAVE_SUPPLIER_USERS = permissionKey(supplierUsersSave);

/** `POST /v1/access/supplier-users` (`supplierUserPaths.invite`): a buyer invites a person at a supplier. */
@Controller('access')
@UseFilters(new WriteErrorFilter())
export class SupplierUsersController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Post('supplier-users')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(SAVE_SUPPLIER_USERS)
  invite(@Req() request: AdminRequest, @Body() body: unknown) {
    return inviteSupplierUser(this.deps, principal(request, SAVE_SUPPLIER_USERS), body);
  }
}
