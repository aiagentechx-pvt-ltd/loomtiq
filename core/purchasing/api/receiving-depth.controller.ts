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
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import { closeExpectedReceiptRestCommand } from '../application/expected-receipt-close-rest';
import { issueGatePassCommand } from '../application/gate-pass';
import { closePalletCommand } from '../application/pallet-close';
import { flagPackageIssueCommand } from '../application/flag-package-issue';
import { recordPackageWeightCommand } from '../application/package-weighing';
import { readGatePassByCode, readGatePassSheet } from '../application/read-gate-pass';
import { readPackageIssueReasons } from '../application/read-package-issue-reasons';
import { readPackageWeightReasons } from '../application/read-package-weight-reasons';
import { readRestClosureReasons } from '../application/read-rest-closure-reasons';
import type { PurchasingCommandOptions } from '../application/options';
import { readReceivedPackages } from '../application/read-received-packages';
import { recordReceivedUnitCommand } from '../application/received-unit-record';
import { readReceivedUnits } from '../application/read-received-units';
import {
  expectedReceiptView,
  gatePassSave,
  goodsReceiptSave,
  goodsReceiptView,
} from '../domain/permissions';
import {
  assertSameDocument,
  commandOptions,
  datedCommandOptions,
  reader,
  writeCaller,
} from './controller-support';
import type { PurchasingDeps } from './deps';
import { signedIn, type PurchasingRequest } from './request';
import { PURCHASING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Gate pass, package weight, package issue, received-package and rest-closing routes; the coded refusals reach the screen as 422. */
@Controller('purchasing')
@UseFilters(new WriteErrorFilter())
export class ReceivingDepthController {
  constructor(@Inject(PURCHASING_DEPS) private readonly deps: PurchasingDeps) {}

  @Post('gate-passes')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gatePassSave))
  async issueGatePass(@Req() request: PurchasingRequest, @Body() body: unknown) {
    return this.run(request, issueGatePassCommand, body);
  }

  /** Static path, so it does not clash with an address that takes an id. */
  @Get('gate-passes/lookup')
  @RequirePermission(permissionKey(expectedReceiptView))
  async gatePassLookup(@Req() request: PurchasingRequest, @Query('code') code: unknown) {
    return { ['data']: await readGatePassByCode(reader(request, this.deps), String(code ?? '')) };
  }

  @Get('expected-receipts/:id/gate-pass')
  @RequirePermission(permissionKey(expectedReceiptView))
  async gatePassSheet(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readGatePassSheet(reader(request, this.deps), id) };
  }

  @Post('goods-receipts/:id/package-weights')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async recordPackageWeight(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'goodsReceiptId');
    return this.run(request, recordPackageWeightCommand, body);
  }

  @Post('goods-receipts/:id/package-issues')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async flagPackageIssue(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'goodsReceiptId');
    return this.run(request, flagPackageIssueCommand, body);
  }

  @Post('goods-receipts/:id/received-units')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async recordReceivedUnit(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'goodsReceiptId');
    return this.run(request, recordReceivedUnitCommand, body);
  }

  @Post('goods-receipts/:id/pallets/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async closePallet(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'goodsReceiptId');
    return this.run(request, closePalletCommand, body);
  }

  @Get('goods-receipts/:id/packages')
  @RequirePermission(permissionKey(goodsReceiptView))
  async receivedPackages(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readReceivedPackages(reader(request, this.deps), id) };
  }

  @Get('goods-receipts/:id/received-units')
  @RequirePermission(permissionKey(goodsReceiptView))
  async receivedUnits(@Req() request: PurchasingRequest, @Param('id') id: string) {
    return { ['data']: await readReceivedUnits(reader(request, this.deps), id) };
  }

  @Get('package-weight-reasons')
  @RequirePermission(permissionKey(goodsReceiptView))
  packageWeightReasons() {
    return { ['data']: readPackageWeightReasons(this.deps.ports) };
  }

  @Get('package-issue-reasons')
  @RequirePermission(permissionKey(goodsReceiptView))
  packageIssueReasons() {
    return { ['data']: readPackageIssueReasons(this.deps.ports) };
  }

  @Get('rest-closure-reasons')
  @RequirePermission(permissionKey(goodsReceiptSave))
  restClosureReasons() {
    return { ['data']: readRestClosureReasons(this.deps.ports) };
  }

  @Post('expected-receipts/:id/close-rest')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(goodsReceiptSave))
  async closeExpectedReceiptRest(
    @Req() request: PurchasingRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameDocument(id, body, 'expectedReceiptId');
    const principal = signedIn(request);
    const options = await datedCommandOptions(principal, this.deps);
    return executeCommand(
      await writeCaller(principal, this.deps),
      closeExpectedReceiptRestCommand(options),
      body,
    );
  }

  private async run<TInput, TResult>(
    request: PurchasingRequest,
    command: (options: PurchasingCommandOptions) => CommandDefinition<TInput, TResult>,
    body: unknown,
  ) {
    const principal = signedIn(request);
    const options = await commandOptions(principal, this.deps);
    return executeCommand(await writeCaller(principal, this.deps), command(options), body);
  }
}
