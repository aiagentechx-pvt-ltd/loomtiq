import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { z } from 'zod';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { cancelMaterialRequestCommand } from '../application/cancel-material-request';
import { issueAgainstRequestCommand } from '../application/issue-against-request';
import { issueUnitsAgainstRequestCommand } from '../application/issue-units-against-request';
import { raiseMaterialRequestCommand } from '../application/raise-material-request';
import { readMaterialRequestHistory } from '../application/read-material-request-history';
import {
  readMaterialRequest,
  readMaterialRequests,
  readRequestReservations,
} from '../application/read-material-requests';
import {
  issueProductionSave,
  materialRequestCancel,
  materialRequestSave,
  materialRequestView,
} from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { readerOf, readPortsOf } from './read-session';
import {
  refuseProductionOrderOverHttp,
  signedInWithBranch,
  type InventoryRequest,
} from './request';
import { INVENTORY_DEPS } from './tokens';
import { writeCaller, writePorts } from './write-session';
import { WriteErrorFilter } from './write-error.filter';

function requireRequestId(materialRequestId: string): string {
  if (!z.uuid().safeParse(materialRequestId).success) {
    throw new NotFoundException();
  }
  return materialRequestId;
}

/** Material request routes under `/inventory/material-requests/…`. */
// Bound here, not only globally: in the full API every module registers a global
// WriteError filter and another module's wins, which would hide inventory's refusal codes.
@UseFilters(new WriteErrorFilter())
@Controller('inventory/material-requests')
export class MaterialRequestController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(materialRequestSave))
  async raise(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    refuseProductionOrderOverHttp(body, 'forDocument');
    return executeCommand(
      await writeCaller(principal, this.deps),
      raiseMaterialRequestCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(materialRequestCancel))
  async cancel(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      cancelMaterialRequestCommand({ branchId: principal.branchId }),
      body,
    );
  }

  @Post('issue')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(issueProductionSave))
  async issue(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      issueAgainstRequestCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('issue-units')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(issueProductionSave))
  async issueUnits(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      issueUnitsAgainstRequestCommand({
        branchId: principal.branchId,
        ports: writePorts(this.deps),
      }),
      body,
    );
  }

  @Get()
  @RequirePermission(permissionKey(materialRequestView))
  async list(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    return { ['data']: await readMaterialRequests(readerOf(principal, this.deps), query) };
  }

  @Get(':materialRequestId')
  @RequirePermission(permissionKey(materialRequestView))
  async one(
    @Req() request: InventoryRequest,
    @Param('materialRequestId') materialRequestId: string,
  ) {
    const principal = signedInWithBranch(request);
    const found = await readMaterialRequest(
      readerOf(principal, this.deps),
      readPortsOf(this.deps),
      requireRequestId(materialRequestId),
    );
    if (found === null) {
      throw new NotFoundException();
    }
    return { ['data']: found };
  }

  @Get(':materialRequestId/reservations')
  @RequirePermission(permissionKey(materialRequestView))
  async reservations(
    @Req() request: InventoryRequest,
    @Param('materialRequestId') materialRequestId: string,
  ) {
    const principal = signedInWithBranch(request);
    return {
      ['data']: await readRequestReservations(
        readerOf(principal, this.deps),
        readPortsOf(this.deps),
        requireRequestId(materialRequestId),
      ),
    };
  }

  @Get(':materialRequestId/history')
  @RequirePermission(permissionKey(materialRequestView))
  async history(
    @Req() request: InventoryRequest,
    @Param('materialRequestId') materialRequestId: string,
    @Query() query: unknown,
  ) {
    const principal = signedInWithBranch(request);
    const found = await readMaterialRequestHistory(
      readerOf(principal, this.deps),
      requireRequestId(materialRequestId),
      query,
    );
    if (found === null) {
      throw new NotFoundException();
    }
    return { ['data']: found };
  }
}
