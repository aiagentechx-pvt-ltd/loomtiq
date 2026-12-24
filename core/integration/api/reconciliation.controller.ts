import { createHash } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { integrationOperationLimits } from '@loomtiq/contracts';
import { readLatestStockCheck, readStockCheck } from '../application/read-stock-check';
import { runStockCheckCommand } from '../application/stock-check';
import { importStockSnapshotCommand } from '../application/stock-snapshot-import';
import { parseStockFile } from '../application/stock-snapshot-parse';
import { previewStockSnapshot } from '../application/stock-snapshot-preview';
import { reconciliationSave, reconciliationView } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { readerOf, signedIn, type IntegrationRequest } from './request';
import { runCommand } from './run-command';
import {
  fileNameOf,
  StockFileSizeFilter,
  type StockFileRequest,
  uploadedFile,
} from './stock-file-upload';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

const stockFileUpload = () =>
  FileInterceptor('file', {
    limits: { fileSize: integrationOperationLimits.snapshotFileBytesMax },
  });

/** The stock files and stock checks of a connection. In an upload, the form field `file` holds the file; the others are text. */
@UseFilters(new WriteErrorFilter(), new StockFileSizeFilter())
@Controller('integration/connections/:connectionId')
export class ReconciliationController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Post('stock-snapshots/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(reconciliationSave))
  @UseInterceptors(stockFileUpload())
  async preview(
    @Req() request: StockFileRequest,
    @Param('connectionId') connectionId: string,
    @Body('takenAt') takenAt: unknown,
  ) {
    const file = uploadedFile(request);
    const { db, resolver } = this.deps;
    const caller = { db, resolver, auth: signedIn(request).auth };
    return {
      ['data']: await previewStockSnapshot(caller, {
        request: { connectionId, takenAt, fileName: fileNameOf(file) },
        bytes: file.buffer,
        now: new Date(),
      }),
    };
  }

  @Post('stock-snapshots')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(reconciliationSave))
  @UseInterceptors(stockFileUpload())
  async importFile(
    @Req() request: StockFileRequest,
    @Param('connectionId') connectionId: string,
    @Body() fields: Record<string, unknown>,
  ) {
    const file = uploadedFile(request);
    return runCommand(
      { deps: this.deps, request },
      importStockSnapshotCommand(await parseStockFile(file.buffer)),
      {
        ...fields,
        connectionId,
        fileName: fileNameOf(file),
        fileSha256: createHash('sha256').update(file.buffer).digest('hex'),
      },
    );
  }

  @Post('stock-checks')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(reconciliationSave))
  async runCheck(
    @Req() request: IntegrationRequest,
    @Param('connectionId') connectionId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const outcome = await runCommand(
      { deps: this.deps, request },
      runStockCheckCommand(this.deps.ports),
      { ...body, connectionId },
    );
    return { ['data']: await readStockCheck(readerOf(this.deps, request), outcome.data.checkId) };
  }

  @Get('stock-checks/latest')
  @RequirePermission(permissionKey(reconciliationView))
  async latestCheck(
    @Req() request: IntegrationRequest,
    @Param('connectionId') connectionId: string,
  ) {
    return { ['data']: await readLatestStockCheck(readerOf(this.deps, request), connectionId) };
  }
}
