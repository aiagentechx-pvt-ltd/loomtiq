import { Controller, Get, Inject, Param, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import type { ItemAdminDeps } from '../application/deps';
import { readItemDetail, readItemList, type ItemReader } from '../application/item-list';
import { itemView } from '../domain/permissions';
import { signedIn, type ItemRequest } from './request';
import { ITEM_ADMIN_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('master-data/items')
export class ItemController {
  constructor(@Inject(ITEM_ADMIN_DEPS) private readonly deps: ItemAdminDeps) {}

  @Get()
  @RequirePermission(permissionKey(itemView))
  async list(@Req() request: ItemRequest, @Query() query: unknown) {
    return { ['data']: await readItemList(this.readerOf(request), query) };
  }

  @Get(':id')
  @RequirePermission(permissionKey(itemView))
  async detail(@Req() request: ItemRequest, @Param('id') id: string) {
    return { ['data']: await readItemDetail(this.readerOf(request), id) };
  }

  private readerOf(request: ItemRequest): ItemReader {
    const { auth, permissions } = signedIn(request);
    const { db, resolver, definitions } = this.deps;
    return { db, resolver, definitions, auth, granted: permissions };
  }
}
