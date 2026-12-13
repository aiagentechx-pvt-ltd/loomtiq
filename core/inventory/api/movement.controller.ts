import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { z } from 'zod';
import { changeStatusCommand } from '../application/change-status';
import { refuse } from '../application/line-support';
import { openingBalanceCommand } from '../application/opening-balance';
import {
  issueToProductionCommand,
  putAwayCommand,
  returnFromProductionCommand,
  transferCommand,
} from '../application/place-stock';
import { productionReportCommand } from '../application/production-report';
import { receiveStockCommand } from '../application/receive-stock';
import { reverseMovementCommand } from '../application/reverse-movement';
import {
  adjustCommand,
  generalIssueCommand,
  scrapCommand,
  shipCommand,
} from '../application/sink-stock';
import {
  adjustmentSave,
  issueGeneralSave,
  issueProductionSave,
  openingBalanceSave,
  productionSave,
  putAwaySave,
  receiptSave,
  returnProductionSave,
  reversalSave,
  scrapSave,
  shipSave,
  statusChangeSave,
  transferSave,
} from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { signedInWithBranch, type InventoryRequest } from './request';
import { INVENTORY_DEPS } from './tokens';
import { writeCaller, writePorts } from './write-session';
import { WriteErrorFilter } from './write-error.filter';

const bodyNamingSourceDocument = z.object({ sourceDocument: z.object({ type: z.string() }) });

/** Movement command routes under `/inventory/movements/…`. */
// Bound here, not only globally: in the full API every module registers a global
// WriteError filter and another module's wins, which would hide inventory's refusal codes.
@UseFilters(new WriteErrorFilter())
@Controller('inventory')
export class MovementController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Post('movements/receipt')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(receiptSave))
  async receiveStock(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      receiveStockCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/put-away')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(putAwaySave))
  async putAway(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      putAwayCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/transfer')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(transferSave))
  async transfer(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    // Only a nested command may give a transfer a source document; over HTTP it would
    // label a plain move as serving a document.
    const named = bodyNamingSourceDocument.safeParse(body);
    if (named.success) {
      refuse('sourceDocument', 'source_document_not_allowed', named.data.sourceDocument.type);
    }
    return executeCommand(
      await writeCaller(principal, this.deps),
      transferCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/adjustment')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(adjustmentSave))
  async adjust(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      adjustCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/status-change')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(statusChangeSave))
  async changeStatus(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      changeStatusCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/issue-to-production')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(issueProductionSave))
  async issueToProduction(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      issueToProductionCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/return-from-production')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(returnProductionSave))
  async returnFromProduction(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      returnFromProductionCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/general-issue')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(issueGeneralSave))
  async generalIssue(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      generalIssueCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/ship')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(shipSave))
  async ship(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      shipCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/scrap')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(scrapSave))
  async scrap(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      scrapCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/opening-balance')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(openingBalanceSave))
  async openingBalance(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      openingBalanceCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/production-report')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(productionSave))
  async productionReport(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      productionReportCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('movements/reversal')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(reversalSave))
  async reverseMovement(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      reverseMovementCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }
}
