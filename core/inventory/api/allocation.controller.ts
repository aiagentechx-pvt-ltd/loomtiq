import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  InternalServerErrorException,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand } from '@loomtiq/write';
import { allocateCommand } from '../application/allocate-stock';
import { readAllocationBoard } from '../application/read-allocation-board';
import { readAllocationBoardSummary } from '../application/read-allocation-board-summary';
import { readAllocationProposal } from '../application/read-allocation-proposal';
import { releaseReservationsCommand } from '../application/release-reservations';
import { allocationCancel, allocationSave, materialRequestView } from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { readerOf, readPortsOf } from './read-session';
import { signedInWithBranch, type InventoryRequest, type SignedIn } from './request';
import { INVENTORY_DEPS } from './tokens';
import { writeCaller, writePorts } from './write-session';
import { WriteErrorFilter } from './write-error.filter';

const NO_BUSINESS_DATE =
  'The host gave inventory no businessDateOf, so the allocation board cannot date its window.';

/** Allocation routes: proposal, allocate, release, and the board with its summary. */
// Bound here, not only globally: in the full API every module registers a global
// WriteError filter and another module's wins, which would hide inventory's refusal codes.
@UseFilters(new WriteErrorFilter())
@Controller('inventory')
export class AllocationController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Get('allocations/proposal')
  @RequirePermission(permissionKey(allocationSave))
  async proposal(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    return {
      ['data']: await readAllocationProposal(
        readerOf(principal, this.deps),
        writePorts(this.deps),
        query,
      ),
    };
  }

  @Post('allocations')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(allocationSave))
  async allocate(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      allocateCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post('allocations/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(allocationCancel))
  async release(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      releaseReservationsCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Get('allocation-board')
  @RequirePermission(permissionKey(materialRequestView))
  async board(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await this.businessDateOf(principal);
    return {
      ['data']: await readAllocationBoard(readerOf(principal, this.deps), readPortsOf(this.deps), {
        businessDate,
        query,
      }),
    };
  }

  @Get('allocation-board/summary')
  @RequirePermission(permissionKey(materialRequestView))
  async summary(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await this.businessDateOf(principal);
    return {
      ['data']: await readAllocationBoardSummary(readerOf(principal, this.deps), {
        businessDate,
        query,
      }),
    };
  }

  private async businessDateOf(principal: SignedIn): Promise<string> {
    const { businessDateOf } = this.deps;
    if (businessDateOf === undefined) {
      throw new InternalServerErrorException(NO_BUSINESS_DATE);
    }
    return businessDateOf(principal.branchId);
  }
}
