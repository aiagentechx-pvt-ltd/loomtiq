import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  orderImportErrors,
  orderImportLimits,
  packingListErrors,
  packingListLimits,
} from '@loomtiq/contracts';
import { storedFileHeaders } from '@loomtiq/files';
import { executeCommand, type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import {
  saveExpectedReceiptCommand,
  submitExpectedReceiptCommand,
} from '../application/expected-receipt';
import { voidExpectedReceiptCommand } from '../application/expected-receipt-void';
import { confirmGoodsReceiptCommand } from '../application/goods-receipt-confirm';
import { discardGoodsReceiptDraftCommand } from '../application/goods-receipt-discard';
import { saveGoodsReceiptDraftCommand } from '../application/goods-receipt-draft';
import { recordUnloadingCommand } from '../application/goods-receipt-unloading';
import { saveSupplierWaitingTermsCommand } from '../application/supplier-waiting-terms';
import { invalid } from '../application/errors';
import type { PurchasingCommandOptions } from '../application/options';
import { readInboundBoard } from '../application/read-board';
import { readInboundSummary } from '../application/read-board-summary';
import { readExpectedReceipt } from '../application/read-expected-receipt';
import { readPackageLabels } from '../application/read-package-labels';
import { readGoodsReceipt } from '../application/read-goods-receipt';
import { readGoodsReceiptPhoto } from '../application/read-goods-receipt-photo';
import { readOpenOrderLines, readOpenOrderSuppliers } from '../application/read-open-order-lines';
import { readPackageTypes } from '../application/read-package-types';
import { commitPackingList } from '../application/packing-list-commit';
import { previewPackingList } from '../application/packing-list-preview';
import { readPackingListTemplate } from '../application/packing-list-template';
import { previewPurchaseOrderImport } from '../application/purchase-order-import-preview';
import { readPurchaseOrderImportTemplate } from '../application/purchase-order-import-template';
import { readPurchaseOrder } from '../application/read-purchase-order';
import { readPurchaseOrders } from '../application/read-purchase-orders';
import { readWaitingStatus } from '../application/read-waiting-status';
import type { PurchasingReadCaller } from '../application/read-support';
import {
  expectedReceiptCancel,
  expectedReceiptEdit,
  expectedReceiptSave,
  expectedReceiptView,
  goodsReceiptCancel,
  goodsReceiptSave,
  goodsReceiptView,
  purchaseOrderSave,
  purchaseOrderView,
  supplierTermsSave,
} from '../domain/permissions';
import type { PurchasingDeps } from './deps';
import { ImportFileSizeFilter } from './packing-list-file-size.filter';
import { activeBranch, signedIn, type PurchasingRequest, type SignedIn } from './request';
import { PURCHASING_DEPS } from './tokens';

/** Multer's uploaded file shape; only the bytes are used. */
interface UploadedBytes {
  readonly buffer: Buffer;
}

interface PhotoResponse {
  status: (code: number) => PhotoResponse;
  setHeader: (name: string, value: string | number) => PhotoResponse;
  end: (body: Uint8Array) => void;
}

/** Purchasing routes. Each holds a `purchasing.<screen>.<action>` key; commands run at the active branch. */
@Controller('purchasing')
export class PurchasingController {
  constructor(@Inject(PURCHASING_DEPS) private readonly deps: PurchasingDeps) {}

  @Get('inbound-board')
  @RequirePermission(permissionKey(expectedReceiptView))
  async inboundBoard(@Req() request: PurchasingRequest, @Query() query: unknown) {
    return { ['data']: await readInboundBoard(reader(request, this.deps), query) };
  }

  @Get('inbound-board/summary')
  @RequirePermission(permissionKey(expectedReceiptView))
  async inboundSummary(@Req() request: PurchasingRequest) {
    return { ['data']: await readInboundSummary(reader(request, this.deps)) };
  }

  @Get('package-types')
  @RequirePermission(permissionKey(expectedReceiptView))
  packageTypes() {
    return { ['data']: readPackageTypes(this.deps.ports) };
  }

  @Get('waiting-status')
  @RequirePermission(permissionKey(expectedReceiptView))
  async waitingStatus(@Req() request: PurchasingRequest, @Query() query: unknown) {
    return { ['data']: await readWaitingStatus(reader(request, this.deps), query) };
  }

  @Get('purchase-orders')
  @RequirePermission(permissionKey(purchaseOrderView))
  async purchaseOrders(@Req() request: PurchasingRequest, @Query() query: unknown) {
    return { ['data']: await readPurchaseOrders(reader(request, this.deps), query) };
  }

  /** Blank purchase-order import .xlsx; static path before `purchase-orders/:id`. */
  @Get('purchase-orders/import/template')
  @RequirePermission(permissionKey(purchaseOrderSave))
  async purchaseOrderImportTemplate(@Res() response: PhotoResponse): Promise<void> {
    sendStoredFile(response, await readPurchaseOrderImportTemplate());
  }

  /** Preview of an uploaded purchase-order import; multipart parts are `file` and JSON `payload`. */
  @Post('purchase-orders/import/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(purchaseOrderSave))
  @UseFilters(new ImportFileSizeFilter(orderImportErrors.fileTooLarge))
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: orderImportLimits.fileBytesMax } }),
  )
  async purchaseOrderImportPreview(
    @Req() request: PurchasingRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const upload = multipartImportUpload(file, payload, {
      fileRequired: 'A purchase order import file is required.',
      payloadRequired: 'The purchase order import request payload is required.',
      payloadMustBeJson: 'The purchase order import request payload must be JSON.',
    });
    return {
      ['data']: await previewPurchaseOrderImport(reader(request, this.deps), upload),
    };
  }

  @Get('purchase-orders/:id')
  @RequirePermission(permissionKey(purchaseOrderView))
  async purchaseOrder(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readPurchaseOrder(reader(request, this.deps), id) };
  }

  @Get('open-order-lines/suppliers')
  @RequirePermission(permissionKey(expectedReceiptSave))
  async openOrderSuppliers(@Req() request: PurchasingRequest) {
    return { ['data']: await readOpenOrderSuppliers(reader(request, this.deps)) };
  }

  @Get('open-order-lines')
  @RequirePermission(permissionKey(expectedReceiptSave))
  async openOrderLines(@Req() request: PurchasingRequest, @Query() query: unknown) {
    return { ['data']: await readOpenOrderLines(reader(request, this.deps), query) };
  }

  /** Packing-list .xlsx for the supplier's open lines; the file name carries the supplier code only. */
  @Get('packing-lists/template')
  @RequirePermission(permissionKey(expectedReceiptSave))
  async packingListTemplate(
    @Req() request: PurchasingRequest,
    @Query() query: unknown,
    @Res() response: PhotoResponse,
  ): Promise<void> {
    sendStoredFile(response, await readPackingListTemplate(reader(request, this.deps), query));
  }

  /** Preview of an uploaded packing list; multipart parts are `file` and JSON `payload` (#46). */
  @Post('packing-lists/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(expectedReceiptSave))
  @UseFilters(new ImportFileSizeFilter(packingListErrors.fileTooLarge))
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: packingListLimits.fileBytesMax } }),
  )
  async packingListPreview(
    @Req() request: PurchasingRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const upload = multipartImportUpload(file, payload, packingListUploadMessages);
    return {
      ['data']: await previewPackingList(reader(request, this.deps), upload),
    };
  }

  /** Commit of an uploaded packing list: preview again, then save and submit one expected receipt. */
  @Post('packing-lists')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(expectedReceiptSave))
  @UseFilters(new ImportFileSizeFilter(packingListErrors.fileTooLarge))
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: packingListLimits.fileBytesMax } }),
  )
  async packingListCommit(
    @Req() request: PurchasingRequest,
    @UploadedFile() file: UploadedBytes | undefined,
    @Body('payload') payload: string | undefined,
  ) {
    const principal = signedIn(request);
    const upload = multipartImportUpload(file, payload, packingListUploadMessages);
    return {
      ['data']: await commitPackingList({
        reader: reader(request, this.deps),
        writer: await writeCaller(principal, this.deps),
        options: await commandOptions(principal, this.deps),
        payload: upload.payload,
        fileBytes: upload.fileBytes,
      }),
    };
  }

  @Get('expected-receipts/:id')
  @RequirePermission(permissionKey(expectedReceiptView))
  async expectedReceipt(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readExpectedReceipt(reader(request, this.deps), id) };
  }

  @Get('expected-receipts/:id/package-labels')
  @RequirePermission(permissionKey(expectedReceiptView))
  async packageLabels(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readPackageLabels(reader(request, this.deps), id) };
  }

  @Get('goods-receipts/:id')
  @RequirePermission(permissionKey(goodsReceiptView))
  async goodsReceipt(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readGoodsReceipt(reader(request, this.deps), id) };
  }

  /**
   * Sends the bytes of one file of a goods receipt the caller may see. A photo opens in the page;
   * any other file downloads. The headers are the shared stored-file ones.
   */
  @Get('goods-receipts/:id/photos/:fileId')
  @RequirePermission(permissionKey(goodsReceiptView))
  async goodsReceiptPhoto(
    @Req() request: PurchasingRequest,
    @Param() address: { id: string; fileId: string },
    @Res() response: PhotoResponse,
  ): Promise<void> {
    const photo = await readGoodsReceiptPhoto(reader(request, this.deps), this.deps.storage, {
      goodsReceiptId: address.id,
      fileId: address.fileId,
    });
    sendStoredFile(response, photo);
  }

  @Post('expected-receipts')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(expectedReceiptSave))
  async saveExpectedReceipt(@Req() request: PurchasingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      saveExpectedReceiptCommand(options),
      body,
    );
  }

  @Post('expected-receipts/:id/submit')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(expectedReceiptEdit))
  async submitExpectedReceipt(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.runExpectedReceiptCommand(request, { id, body }, submitExpectedReceiptCommand);
  }

  @Post('expected-receipts/:id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(expectedReceiptCancel))
  async voidExpectedReceipt(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.runExpectedReceiptCommand(request, { id, body }, voidExpectedReceiptCommand);
  }

  @Post('goods-receipts')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async saveDraft(@Req() request: PurchasingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      saveGoodsReceiptDraftCommand(options),
      body,
    );
  }

  @Post('goods-receipts/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async confirm(@Req() request: PurchasingRequest, @Param('id') id: string, @Body() body: unknown) {
    assertSameReceipt(id, body, 'goodsReceiptId');
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      confirmGoodsReceiptCommand(options),
      body,
    );
  }

  @Post('goods-receipts/:id/discard')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptCancel))
  async discard(@Req() request: PurchasingRequest, @Param('id') id: string, @Body() body: unknown) {
    assertSameReceipt(id, body, 'goodsReceiptId');
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      discardGoodsReceiptDraftCommand(options),
      body,
    );
  }

  @Post('goods-receipts/:id/unloading')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async recordUnloading(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameReceipt(id, body, 'goodsReceiptId');
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      recordUnloadingCommand(options),
      body,
    );
  }

  /** Runs a command on the expected receipt in the address; a body that names another one is refused. */
  @Post('supplier-waiting-terms')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(supplierTermsSave))
  async saveSupplierWaitingTerms(@Req() request: PurchasingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      saveSupplierWaitingTermsCommand(options),
      body,
    );
  }

  private async runExpectedReceiptCommand<TInput, TResult>(
    request: PurchasingRequest,
    target: { id: string; body: unknown },
    command: (options: PurchasingCommandOptions) => CommandDefinition<TInput, TResult>,
  ) {
    assertSameReceipt(target.id, target.body, 'expectedReceiptId');
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(await writeCaller(principal, this.deps), command(options), target.body);
  }
}

function reader(request: PurchasingRequest, deps: PurchasingDeps): PurchasingReadCaller {
  return {
    db: deps.db,
    auth: signedIn(request).auth,
    resolver: deps.resolver,
    ports: deps.ports,
    activeBranchId: signedIn(request).activeBranchId,
    ...(deps.businessDateOf ? { businessDateOf: deps.businessDateOf } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  };
}

async function writeCaller(principal: SignedIn, deps: PurchasingDeps): Promise<WriteCaller> {
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    scope: await deps.resolver.resolve(principal.auth),
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}

async function commandOptions(
  principal: SignedIn,
  deps: PurchasingDeps,
): Promise<PurchasingCommandOptions> {
  const branchId = activeBranch(principal);
  return {
    branchId,
    companyId: await deps.ports.companyOfBranch(principal.auth, branchId),
    ports: deps.ports,
    granted: principal.permissions,
    ...(deps.businessDateOf ? { businessDateOf: deps.businessDateOf } : {}),
  };
}

const packingListUploadMessages = {
  fileRequired: 'A packing list file is required.',
  payloadRequired: 'The packing list request payload is required.',
  payloadMustBeJson: 'The packing list request payload must be JSON.',
};

/** Validate multipart `file` + JSON `payload` for packing-list and order-import preview. */
function multipartImportUpload(
  file: UploadedBytes | undefined,
  payload: string | undefined,
  messages: {
    fileRequired: string;
    payloadRequired: string;
    payloadMustBeJson: string;
  },
): { payload: unknown; fileBytes: Uint8Array } {
  if (file === undefined) {
    throw invalid('file', messages.fileRequired);
  }
  if (payload === undefined || payload === '') {
    throw invalid('payload', messages.payloadRequired);
  }
  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(payload) as unknown;
  } catch {
    throw invalid('payload', messages.payloadMustBeJson);
  }
  return { payload: parsedPayload, fileBytes: new Uint8Array(file.buffer) };
}

/** The id in the URL is the document; a body that names another one is refused. */
function assertSameReceipt(
  urlId: string,
  body: unknown,
  idField: 'expectedReceiptId' | 'goodsReceiptId',
): void {
  const bodyId = typeof body === 'object' && body !== null ? Reflect.get(body, idField) : undefined;
  if (bodyId !== urlId) {
    throw invalid(idField, 'The id in the address and in the body must be the same.');
  }
}

/** Bytes of a stored or built file with the shared Content-Disposition headers. */
function sendStoredFile(
  response: PhotoResponse,
  file: { name: string; contentType: string; body: Uint8Array },
): void {
  const headers = storedFileHeaders({
    name: file.name,
    contentType: file.contentType,
    sizeInBytes: file.body.length,
  });
  response.status(HttpStatus.OK);
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
  response.end(file.body);
}
