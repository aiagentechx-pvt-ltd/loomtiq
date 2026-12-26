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
  Res,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { packingListErrors, packingListLimits } from '@loomtiq/contracts';
import { executeCommand } from '@loomtiq/write';
import { issueGatePassCommand } from '../application/gate-pass';
import { commitPackingList } from '../application/packing-list-commit';
import { previewPackingList } from '../application/packing-list-preview';
import { readPackingListTemplate } from '../application/packing-list-template';
import { readGatePassSheet } from '../application/read-gate-pass';
import { readSupplierOrder } from '../application/read-supplier-order';
import { readSupplierPortalHome } from '../application/read-supplier-portal-home';
import { supplierPortalSave, supplierPortalView } from '../domain/permissions';
import {
  commandOptions,
  reader,
  sendStoredFile,
  writeCaller,
  type PhotoResponse,
} from './controller-support';
import type { PurchasingDeps } from './deps';
import {
  multipartImportUpload,
  packingListUploadMessages,
  type UploadedBytes,
} from './multipart-import-upload';
import { ImportFileSizeFilter } from './packing-list-file-size.filter';
import { signedIn, type PurchasingRequest } from './request';
import {
  assertSupplierUser,
  portalSupplier,
  supplierCommitInput,
  supplierPreviewInput,
} from './supplier-portal-support';
import { PURCHASING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

const uploadLimit = { limits: { fileSize: packingListLimits.fileBytesMax } };

/** Supplier portal routes. The supplier is the signed-in user's, never read from a query or a body. */
@Controller('purchasing/supplier-portal')
@UseFilters(new WriteErrorFilter())
export class SupplierPortalController {
  constructor(@Inject(PURCHASING_DEPS) private readonly deps: PurchasingDeps) {}

  /** The supplier's home: its open shipments and gate passes. */
  @Get('home')
  @RequirePermission(permissionKey(supplierPortalView))
  async home(@Req() request: PurchasingRequest) {
    assertSupplierUser(request);
    return { ['data']: await readSupplierPortalHome(reader(request, this.deps)) };
  }

  /** One confirmed order of the signed-in supplier, with its lines and open quantities. */
  @Get('purchase-orders/:purchaseOrderId')
  @RequirePermission(permissionKey(supplierPortalView))
  async order(
    @Req() request: PurchasingRequest,
    @Param('purchaseOrderId') purchaseOrderId: string,
  ) {
    assertSupplierUser(request);
    return { ['data']: await readSupplierOrder(reader(request, this.deps), purchaseOrderId) };
  }

  /** Packing-list .xlsx for the signed-in supplier's open lines. */
  @Get('packing-lists/template')
  @RequirePermission(permissionKey(supplierPortalView))
  async packingListTemplate(
    @Req() request: PurchasingRequest,
    @Res() response: PhotoResponse,
  ): Promise<void> {
    const supplierId = portalSupplier(request);
    sendStoredFile(
      response,
      await readPackingListTemplate(reader(request, this.deps), { supplierId }),
    );
  }

  /** Preview of an uploaded packing list for the signed-in supplier; parts are `file` and JSON `payload`. */
  @Post('packing-lists/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(supplierPortalSave))
  @UseFilters(new ImportFileSizeFilter(packingListErrors.fileTooLarge))
  @UseInterceptors(FileInterceptor('file', uploadLimit))
  async packingListPreview(
    @Req() request: PurchasingRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const supplierId = portalSupplier(request);
    const upload = multipartImportUpload(file, payload, packingListUploadMessages);
    return {
      ['data']: await previewPackingList(reader(request, this.deps), {
        payload: supplierPreviewInput(upload.payload, supplierId),
        fileBytes: upload.fileBytes,
      }),
    };
  }

  /** Commit of an uploaded packing list for the signed-in supplier; parts are `file` and JSON `payload`. */
  @Post('packing-lists')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(supplierPortalSave))
  @UseFilters(new ImportFileSizeFilter(packingListErrors.fileTooLarge))
  @UseInterceptors(FileInterceptor('file', uploadLimit))
  async packingListCommit(
    @Req() request: PurchasingRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const supplierId = portalSupplier(request);
    const principal = signedIn(request);
    const upload = multipartImportUpload(file, payload, packingListUploadMessages);
    return {
      ['data']: await commitPackingList({
        reader: reader(request, this.deps),
        writer: await writeCaller(principal, this.deps),
        options: await commandOptions(principal, this.deps),
        payload: supplierCommitInput(upload.payload, supplierId),
        fileBytes: upload.fileBytes,
      }),
    };
  }

  /** The gate-pass sheet of one of the signed-in supplier's expected receipts. */
  @Get('expected-receipts/:expectedReceiptId/gate-pass')
  @RequirePermission(permissionKey(supplierPortalView))
  async gatePassSheet(
    @Req() request: PurchasingRequest,
    @Param('expectedReceiptId') expectedReceiptId: string,
  ) {
    assertSupplierUser(request);
    // The receipt's visibility comes from the supplier-scoped reader (row-level security), not from this call.
    return { ['data']: await readGatePassSheet(reader(request, this.deps), expectedReceiptId) };
  }

  /** Issues the gate pass of one of the signed-in supplier's expected receipts. */
  @Post('gate-passes')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(supplierPortalSave))
  async gatePassIssue(@Req() request: PurchasingRequest, @Body() body: unknown) {
    assertSupplierUser(request);
    // The receipt's visibility comes from the supplier-scoped command (assertOwnReceipt), not from this call.
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      issueGatePassCommand(options),
      body,
    );
  }
}
