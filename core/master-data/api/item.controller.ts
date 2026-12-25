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
import type { ItemAdminDeps, MasterDataWriteDeps } from '../application/deps';
import { createItem, updateItem } from '../application/item';
import {
  readItemDetail,
  readItemList,
  readItemVariants,
  type ItemReader,
} from '../application/item-list';
import { createItemVariant, updateVariantOfItem } from '../application/item-variant';
import { itemEdit, itemSave, itemView } from '../domain/permissions';
import { requireSameItemId, withItemId } from './path-item';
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

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(itemSave))
  create(@Req() request: ItemRequest, @Body() body: unknown) {
    return createItem(this.writerOf(request), body);
  }

  @Patch(':id')
  @RequirePermission(permissionKey(itemEdit))
  update(@Req() request: ItemRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateItem(this.writerOf(request), id, body);
  }

  @Get(':id/variants')
  @RequirePermission(permissionKey(itemView))
  async variants(@Req() request: ItemRequest, @Param('id') id: string) {
    return { ['data']: await readItemVariants(this.readerOf(request), id) };
  }

  @Post(':id/variants')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(itemSave))
  async createVariant(@Req() request: ItemRequest, @Param('id') id: string, @Body() body: unknown) {
    return createItemVariant(this.writerOf(request), withItemId(body, id));
  }

  @Patch(':id/variants/:variantId')
  @RequirePermission(permissionKey(itemEdit))
  async updateVariant(
    @Req() request: ItemRequest,
    @Param() path: { id: string; variantId: string },
    @Body() body: unknown,
  ) {
    requireSameItemId(body, path.id);
    const variant = { id: path.variantId, itemId: path.id };
    return updateVariantOfItem(this.writerOf(request), variant, body);
  }

  private readerOf(request: ItemRequest): ItemReader {
    const { auth, permissions } = signedIn(request);
    const { db, resolver, definitions } = this.deps;
    return { db, resolver, definitions, auth, granted: permissions };
  }

  private writerOf(request: ItemRequest): MasterDataWriteDeps {
    const { auth, loginId, permissions } = signedIn(request);
    return {
      ...this.deps,
      auth,
      granted: permissions,
      actor: { type: 'user', id: auth.userId, label: loginId },
    };
  }
}
