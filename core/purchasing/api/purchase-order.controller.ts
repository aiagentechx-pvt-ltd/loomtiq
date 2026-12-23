import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  savePurchaseOrderCommand,
} from '../application/purchase-order';
import { purchaseOrderApprove, purchaseOrderSave } from '../domain/permissions';
import { assertSameDocument, commandOptions, writeCaller } from './controller-support';
import type { PurchasingDeps } from './deps';
import { signedIn, type PurchasingRequest } from './request';
import { PURCHASING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Saving and confirming a purchase order at the active branch. */
@Controller('purchasing')
@UseFilters(new WriteErrorFilter())
export class PurchaseOrderController {
  constructor(@Inject(PURCHASING_DEPS) private readonly deps: PurchasingDeps) {}

  @Post('purchase-orders')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(purchaseOrderSave))
  async savePurchaseOrder(@Req() request: PurchasingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      savePurchaseOrderCommand(options),
      body,
    );
  }

  @Post('purchase-orders/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(purchaseOrderApprove))
  async confirmPurchaseOrder(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'purchaseOrderId');
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      confirmPurchaseOrderCommand(options),
      body,
    );
  }
}
