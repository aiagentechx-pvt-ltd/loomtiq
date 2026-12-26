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
import { handlingUnitPaths, trackingCommandPaths } from '@loomtiq/contracts';
import { executeCommand } from '@loomtiq/write';
import { changeHandlingUnitStatusCommand } from '../application/change-handling-unit-status';
import {
  issueHandlingUnitsToProductionCommand,
  putAwayHandlingUnitsCommand,
  returnHandlingUnitsFromProductionCommand,
  transferHandlingUnitsCommand,
} from '../application/move-handling-units';
import { nestHandlingUnitCommand } from '../application/nest-handling-unit';
import { packCommand, unpackCommand } from '../application/pack-stock';
import { recordAttributesCommand } from '../application/record-attributes';
import { setTrackingDimensionsCommand } from '../application/set-tracking-dimensions';
import { shipHandlingUnitsCommand } from '../application/ship-handling-units';
import {
  attributeSave,
  handlingUnitSave,
  issueProductionSave,
  packSave,
  putAwaySave,
  returnProductionSave,
  shipSave,
  statusChangeSave,
  trackingPolicySave,
  transferSave,
  unpackSave,
} from '../domain/permissions';
import type { InventoryDeps } from './deps';
import {
  refuseMaterialRequestOverHttp,
  refuseProductionOrderOverHttp,
  refuseSourceDocumentOverHttp,
  routeOf,
  signedInWithBranch,
  type InventoryRequest,
} from './request';
import { INVENTORY_DEPS } from './tokens';
import { writeCaller, writePorts } from './write-session';
import { WriteErrorFilter } from './write-error.filter';

/**
 * The Phase 1 handling-unit commands, and the tracking commands that make an item kept in units
 * and measure its units, at the contract's paths.
 */
// Bound here, not only globally: in the full API every module registers a global
// WriteError filter and another module's wins, which would hide inventory's refusal codes.
@UseFilters(new WriteErrorFilter())
@Controller('inventory')
export class HandlingUnitController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Post(routeOf(trackingCommandPaths.trackingDimensions))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(trackingPolicySave))
  async setTrackingDimensions(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      setTrackingDimensionsCommand,
      body,
    );
  }

  @Post(routeOf(trackingCommandPaths.attributes))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(attributeSave))
  async recordAttributes(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      recordAttributesCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.pack))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(packSave))
  async pack(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      packCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.unpack))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(unpackSave))
  async unpack(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      unpackCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.putAway))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(putAwaySave))
  async putAwayUnits(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      putAwayHandlingUnitsCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.transfer))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(transferSave))
  async transferUnits(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    refuseSourceDocumentOverHttp(body);
    return executeCommand(
      await writeCaller(principal, this.deps),
      transferHandlingUnitsCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.issueToProduction))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(issueProductionSave))
  async issueUnitsToProduction(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    refuseProductionOrderOverHttp(body, 'sourceDocument');
    refuseMaterialRequestOverHttp(body);
    return executeCommand(
      await writeCaller(principal, this.deps),
      issueHandlingUnitsToProductionCommand({
        branchId: principal.branchId,
        ports: writePorts(this.deps),
      }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.returnFromProduction))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(returnProductionSave))
  async returnUnitsFromProduction(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    refuseProductionOrderOverHttp(body, 'sourceDocument');
    return executeCommand(
      await writeCaller(principal, this.deps),
      returnHandlingUnitsFromProductionCommand({
        branchId: principal.branchId,
        ports: writePorts(this.deps),
      }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.shipUnits))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(shipSave))
  async shipUnits(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    refuseProductionOrderOverHttp(body, 'sourceDocument');
    return executeCommand(
      await writeCaller(principal, this.deps),
      shipHandlingUnitsCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.changeStatus))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(statusChangeSave))
  async changeUnitStatus(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      changeHandlingUnitStatusCommand({
        branchId: principal.branchId,
        ports: writePorts(this.deps),
      }),
      body,
    );
  }

  @Post(routeOf(handlingUnitPaths.nest))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(handlingUnitSave))
  async nest(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      nestHandlingUnitCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }
}
