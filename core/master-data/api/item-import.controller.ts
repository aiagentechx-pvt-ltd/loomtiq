import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { itemImportLimits } from '@loomtiq/contracts';
import type { ItemAdminDeps } from '../application/deps';
import { commitItemImport } from '../application/item-import-commit';
import { previewItemImport } from '../application/item-import-preview';
import { buildItemImportTemplate } from '../application/item-import-template';
import { itemSave, itemView } from '../domain/permissions';
import { ImportFileSizeFilter } from './import-file-size.filter';
import { itemImportUpload, type UploadedBytes } from './multipart-import-upload';
import { writerOf, type ItemRequest } from './request';
import { ITEM_ADMIN_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

const uploadedFile = FileInterceptor('file', {
  limits: { fileSize: itemImportLimits.fileBytesMax },
});

@UseFilters(new WriteErrorFilter(), new ImportFileSizeFilter())
@Controller('master-data/items/import')
export class ItemImportController {
  constructor(@Inject(ITEM_ADMIN_DEPS) private readonly deps: ItemAdminDeps) {}

  @Get('template')
  @RequirePermission(permissionKey(itemView))
  async template(): Promise<StreamableFile> {
    const { name, contentType, body } = await buildItemImportTemplate(this.deps.definitions);
    return new StreamableFile(body, {
      type: contentType,
      disposition: `attachment; filename="${name}"`,
    });
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(itemSave))
  @UseInterceptors(uploadedFile)
  async preview(
    @Req() request: ItemRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const upload = itemImportUpload(file, payload);
    return { ['data']: await previewItemImport(writerOf(this.deps, request), upload) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(itemSave))
  @UseInterceptors(uploadedFile)
  async commit(
    @Req() request: ItemRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const upload = itemImportUpload(file, payload);
    return { ['data']: await commitItemImport(writerOf(this.deps, request), upload) };
  }
}
