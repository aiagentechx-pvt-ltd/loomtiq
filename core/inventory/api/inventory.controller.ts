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
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { holdReasonPaths, inventoryReadPaths, placeRulePaths } from '@loomtiq/contracts';
import { executeCommand } from '@loomtiq/write';
import { createLocationCommand } from '../application/create-location';
import type { InventoryReadPorts, InventoryReader } from '../application/read-deps';
import { readHandlingUnit } from '../application/read-handling-unit';
import { readHoldReasons } from '../application/read-hold-reasons';
import { readLedger } from '../application/read-ledger';
import { readLotInputs } from '../application/read-lot-inputs';
import { readMovement } from '../application/read-movement';
import { readMovements } from '../application/read-movements';
import { readNearlyFullPlaces } from '../application/read-nearly-full-places';
import { readPutAwayQueue } from '../application/read-put-away-queue';
import { readPutAwaySuggestions } from '../application/read-put-away-suggestions';
import { readStockStateLabels } from '../application/read-labels';
import { readLocations } from '../application/read-locations';
import { readPickOrder } from '../application/read-pick-order';
import { readPlaceRack } from '../application/read-place-rack';
import { readPlaceRules } from '../application/read-place-rules';
import { readPlaceZones } from '../application/read-place-zones';
import { readPlacesWithoutZone } from '../application/read-places-without-zone';
import { readRequestableItems } from '../application/read-requestable-items';
import { readScan } from '../application/read-scan';
import { readStock, readStockLine } from '../application/read-stock';
import { readStockGroups } from '../application/read-stock-groups';
import { readStockSummary } from '../application/read-summary';
import { savePlaceRuleCommand } from '../application/save-place-rule';
import { setInspectionRequiredCommand } from '../application/set-inspection-required';
import {
  ledgerView,
  locationSave,
  placeRuleSave,
  placeRuleView,
  stockView,
  trackingPolicySave,
} from '../domain/permissions';
import type { InventoryDeps } from './deps';
import { businessDateOf, readPortsOf } from './read-session';
import { routeOf, signedInWithBranch, type InventoryRequest } from './request';
import { INVENTORY_DEPS } from './tokens';
import { writeCaller, writePorts } from './write-session';
import { WriteErrorFilter } from './write-error.filter';

/** Nest names a path parameter with a colon; the contract names it in braces. */
const HANDLING_UNIT_ROUTE = routeOf(inventoryReadPaths.handlingUnit).replace(
  '{handlingUnitId}',
  ':handlingUnitId',
);

const LOT_INPUTS_ROUTE = routeOf(inventoryReadPaths.lotInputs).replace('{lotId}', ':lotId');

/** Inventory non-movement routes. Movement commands live on MovementController. */
// Bound here, not only globally: in the full API every module registers a global
// WriteError filter and another module's wins, which would hide inventory's refusal codes.
@UseFilters(new WriteErrorFilter())
@Controller('inventory')
export class InventoryController {
  constructor(@Inject(INVENTORY_DEPS) private readonly deps: InventoryDeps) {}

  @Post('locations')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(locationSave))
  async createLocation(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      createLocationCommand({ branchId: principal.branchId }),
      body,
    );
  }

  @Post('tracking-policy')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(trackingPolicySave))
  async setTrackingPolicy(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      setInspectionRequiredCommand,
      body,
    );
  }

  @Get('stock-state-labels')
  @RequirePermission(permissionKey(stockView))
  stockStateLabels(@Req() request: InventoryRequest) {
    signedInWithBranch(request);
    return { ['data']: readStockStateLabels(readPorts(this.deps)) };
  }

  @Get(routeOf(holdReasonPaths.holdReasons))
  @RequirePermission(permissionKey(stockView))
  holdReasons() {
    return { ['data']: readHoldReasons(readPorts(this.deps)) };
  }

  @Get('stock-summary')
  @RequirePermission(permissionKey(stockView))
  async stockSummary(@Req() request: InventoryRequest, @Query() query: unknown) {
    return {
      ['data']: await readStockSummary(reader(request, this.deps), readPorts(this.deps), query),
    };
  }

  @Get('stock')
  @RequirePermission(permissionKey(stockView))
  async stock(@Req() request: InventoryRequest, @Query() query: unknown) {
    return { ['data']: await readStock(reader(request, this.deps), readPorts(this.deps), query) };
  }

  @Get('stock-groups')
  @RequirePermission(permissionKey(stockView))
  async stockGroups(@Req() request: InventoryRequest, @Query() query: unknown) {
    return {
      ['data']: await readStockGroups(reader(request, this.deps), readPorts(this.deps), query),
    };
  }

  // Declared before the stock line route, whose parameter would take `pick-order` as a key.
  @Get(routeOf(inventoryReadPaths.stockPickOrder))
  @RequirePermission(permissionKey(stockView))
  async pickOrder(@Req() request: InventoryRequest, @Query() query: unknown) {
    const principal = signedInWithBranch(request);
    const today = await businessDateOf(principal, this.deps);
    return {
      ['data']: await readPickOrder(reader(request, this.deps), writePorts(this.deps), {
        query,
        branchId: principal.branchId,
        today,
        at: new Date(),
      }),
    };
  }

  @Get('stock/:stockKeyId')
  @RequirePermission(permissionKey(stockView))
  async stockLine(@Req() request: InventoryRequest, @Param('stockKeyId') stockKeyId: string) {
    const line = await readStockLine(reader(request, this.deps), readPorts(this.deps), stockKeyId);
    if (line === null) {
      throw new NotFoundException();
    }
    return { ['data']: line };
  }

  @Get('ledger')
  @RequirePermission(permissionKey(ledgerView))
  async ledger(@Req() request: InventoryRequest, @Query() query: unknown) {
    return {
      ['data']: await readLedger(reader(request, this.deps), readPorts(this.deps), query),
    };
  }

  @Get('movements')
  @RequirePermission(permissionKey(ledgerView))
  async movements(@Req() request: InventoryRequest, @Query() query: unknown) {
    return { ['data']: await readMovements(reader(request, this.deps), query) };
  }

  @Get('movements/:movementId')
  @RequirePermission(permissionKey(ledgerView))
  async movement(
    @Req() request: InventoryRequest,
    @Param('movementId') movementId: string,
    @Query() query: unknown,
  ) {
    const view = await readMovement(reader(request, this.deps), readPorts(this.deps), {
      movementId,
      query,
    });
    if (view === null) {
      throw new NotFoundException();
    }
    return { ['data']: view };
  }

  @Get('put-away-queue')
  @RequirePermission(permissionKey(stockView))
  async putAwayQueue(@Req() request: InventoryRequest, @Query() query: unknown) {
    return {
      ['data']: await readPutAwayQueue(reader(request, this.deps), readPorts(this.deps), query),
    };
  }

  @Get(routeOf(placeRulePaths.rules))
  @RequirePermission(permissionKey(placeRuleView))
  async placeRules(@Req() request: InventoryRequest) {
    return { ['data']: await readPlaceRules(reader(request, this.deps)) };
  }

  @Get(routeOf(placeRulePaths.zones))
  @RequirePermission(permissionKey(placeRuleView))
  placeZones() {
    return { ['data']: readPlaceZones(readPorts(this.deps)) };
  }

  @Get(routeOf(placeRulePaths.withoutZone))
  @RequirePermission(permissionKey(placeRuleView))
  async placesWithoutZone(@Req() request: InventoryRequest, @Query() query: unknown) {
    return { ['data']: await readPlacesWithoutZone(reader(request, this.deps), query) };
  }

  @Get(routeOf(placeRulePaths.nearlyFull))
  @RequirePermission(permissionKey(stockView))
  async nearlyFullPlaces(@Req() request: InventoryRequest) {
    return {
      ['data']: await readNearlyFullPlaces(reader(request, this.deps), readPorts(this.deps)),
    };
  }

  @Post(routeOf(placeRulePaths.rules))
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(placeRuleSave))
  async savePlaceRule(@Req() request: InventoryRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await writeCaller(principal, this.deps),
      savePlaceRuleCommand({ branchId: principal.branchId, ports: writePorts(this.deps) }),
      body,
    );
  }

  @Get(routeOf(placeRulePaths.suggestions))
  @RequirePermission(permissionKey(stockView))
  async putAwaySuggestions(@Req() request: InventoryRequest, @Query() query: unknown) {
    return {
      ['data']: await readPutAwaySuggestions(
        reader(request, this.deps),
        readPorts(this.deps),
        query,
      ),
    };
  }

  @Get('locations')
  @RequirePermission(permissionKey(stockView))
  async locations(@Req() request: InventoryRequest, @Query() query: unknown) {
    return { ['data']: await readLocations(reader(request, this.deps), query) };
  }

  @Get('locations/:locationId/rack')
  @RequirePermission(permissionKey(stockView))
  async placeRack(@Req() request: InventoryRequest, @Param('locationId') locationId: string) {
    const rack = await readPlaceRack(reader(request, this.deps), locationId);
    if (rack === null) {
      throw new NotFoundException();
    }
    return { ['data']: rack };
  }

  @Get(HANDLING_UNIT_ROUTE)
  @RequirePermission(permissionKey(stockView))
  async handlingUnit(
    @Req() request: InventoryRequest,
    @Param('handlingUnitId') handlingUnitId: string,
  ) {
    const view = await readHandlingUnit(
      reader(request, this.deps),
      readPorts(this.deps),
      handlingUnitId,
    );
    if (view === null) {
      throw new NotFoundException();
    }
    return { ['data']: view };
  }

  @Get(LOT_INPUTS_ROUTE)
  @RequirePermission(permissionKey(stockView))
  async lotInputs(@Req() request: InventoryRequest, @Param('lotId') lotId: string) {
    const inputs = await readLotInputs(reader(request, this.deps), lotId);
    if (inputs === null) {
      throw new NotFoundException();
    }
    return { ['data']: inputs };
  }

  @Get(routeOf(inventoryReadPaths.scan))
  @RequirePermission(permissionKey(stockView))
  async scan(@Req() request: InventoryRequest, @Query() query: unknown) {
    const businessDate = await businessDateOf(signedInWithBranch(request), this.deps);
    return { ['data']: await readScan(reader(request, this.deps), query, businessDate) };
  }

  @Get('items')
  @RequirePermission(permissionKey(stockView))
  async items(@Req() request: InventoryRequest, @Query() query: unknown) {
    return {
      ['data']: await readRequestableItems(reader(request, this.deps), readPorts(this.deps), query),
    };
  }
}

function reader(request: InventoryRequest, deps: InventoryDeps): InventoryReader {
  const principal = signedInWithBranch(request);
  const { db, resolver, ports } = deps;
  return { db, auth: principal.auth, resolver, personNames: ports.personNames };
}

function readPorts(deps: InventoryDeps): InventoryReadPorts {
  return {
    ...readPortsOf(deps),
    ...(deps.ports.placeZones && { placeZones: deps.ports.placeZones }),
    ...(deps.ports.placeZoneLabels && { placeZoneLabels: deps.ports.placeZoneLabels }),
    ...(deps.ports.holdReasons && { holdReasons: deps.ports.holdReasons }),
    ...(deps.ports.holdReasonLabels && { holdReasonLabels: deps.ports.holdReasonLabels }),
  };
}
