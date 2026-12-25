import { Controller, Get, Inject, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readItemDefinitions } from '../application/definitions-view';
import type { ItemAdminDeps } from '../application/deps';
import { itemView } from '../domain/permissions';
import { signedIn, type ItemRequest } from './request';
import { ITEM_ADMIN_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('master-data/item-definitions')
export class ItemDefinitionsController {
  constructor(@Inject(ITEM_ADMIN_DEPS) private readonly deps: ItemAdminDeps) {}

  @Get()
  @RequirePermission(permissionKey(itemView))
  definitions(@Req() request: ItemRequest) {
    const { auth, permissions } = signedIn(request);
    const caller = { auth, granted: permissions };
    return { ['data']: readItemDefinitions(caller, this.deps.definitionsView) };
  }
}
