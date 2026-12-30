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
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { readSupplierClaim, readSupplierClaims } from '../application/read-supplier-claims';
import { settleSupplierClaimCommand } from '../application/supplier-claim-settle';
import { withdrawSupplierClaimCommand } from '../application/supplier-claim-withdraw';
import { goodsReceiptApprove, goodsReceiptView } from '../domain/permissions';
import { assertSameDocument, commandOptions, reader, writeCaller } from './controller-support';
import type { PurchasingDeps } from './deps';
import { signedIn, type PurchasingRequest } from './request';
import { PURCHASING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The claims against suppliers: the list, one with its history, settling and withdrawing. */
@Controller('purchasing/supplier-claims')
@UseFilters(new WriteErrorFilter())
export class SupplierClaimController {
  constructor(@Inject(PURCHASING_DEPS) private readonly deps: PurchasingDeps) {}

  @Get()
  @RequirePermission(permissionKey(goodsReceiptView))
  async claims(@Req() request: PurchasingRequest, @Query() query: unknown) {
    return { ['data']: await readSupplierClaims(reader(request, this.deps), query) };
  }

  @Get(':id')
  @RequirePermission(permissionKey(goodsReceiptView))
  async claim(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readSupplierClaim(reader(request, this.deps), id) };
  }

  @Post(':id/settle')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptApprove))
  async settle(@Req() request: PurchasingRequest, @Param('id') id: string, @Body() body: unknown) {
    assertSameDocument(id, body, 'claimId');
    const principal = signedIn(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      settleSupplierClaimCommand(await commandOptions(principal, this.deps)),
      body,
    );
  }

  @Post(':id/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptApprove))
  async withdraw(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'claimId');
    const principal = signedIn(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      withdrawSupplierClaimCommand(await commandOptions(principal, this.deps)),
      body,
    );
  }
}
