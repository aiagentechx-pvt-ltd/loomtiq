import {
  Body,
  Controller,
  Get,
  Header,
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
import type { AdminDeps } from '../application/admin';
import { enrolDevice, listDevices, revokeDevice } from '../application/devices';
import { devicesEdit, devicesSave, devicesView } from '../domain/permissions';
import { ADMIN_DEPS, principal, type AdminRequest } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

const VIEW_DEVICES = permissionKey(devicesView);
const SAVE_DEVICES = permissionKey(devicesSave);
const EDIT_DEVICES = permissionKey(devicesEdit);

/** Floor devices: list, enrol and revoke. Badges and PINs are separate tasks. */
@Controller('access/devices')
@UseFilters(new WriteErrorFilter())
export class DeviceController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @RequirePermission(VIEW_DEVICES)
  list(@Req() request: AdminRequest, @Query() query: Record<string, unknown>) {
    return listDevices(this.deps, principal(request, VIEW_DEVICES), query);
  }

  /** The answer holds the device credential once, so it is never cached. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(SAVE_DEVICES)
  enrol(@Req() request: AdminRequest, @Body() body: unknown) {
    return enrolDevice(this.deps, principal(request, SAVE_DEVICES), body);
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT_DEVICES)
  revoke(@Req() request: AdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return revokeDevice(this.deps, principal(request, EDIT_DEVICES), { id, body });
  }
}
