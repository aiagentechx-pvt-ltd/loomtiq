import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { recordGateInSchema } from '@loomtiq/contracts';
import {
  executeCommand,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
  type WriteCaller,
} from '@loomtiq/write';
import { assignDockDoorCommand } from '../application/assign-dock-door';
import { bookDockSlotCommand } from '../application/book-dock-slot';
import { cancelDockSlotCommand } from '../application/cancel-dock-slot';
import { changeDockSlotCommand } from '../application/change-dock-slot';
import { recordGateInCommand } from '../application/gate-in';
import { recordGateOutCommand } from '../application/gate-out';
import {
  readGateVisit,
  readOnSiteVisits,
  type GateReadCaller,
} from '../application/read-gate-visit';
import { holdVehicleCommand } from '../application/hold-vehicle';
import { readDockDoors } from '../application/read-dock-doors';
import { readDockSchedule } from '../application/read-dock-schedule';
import { readDockSlot } from '../application/read-dock-slot';
import { readGateStop, readGateStops } from '../application/read-gate-stops';
import { readPassRegister } from '../application/read-pass-register';
import { readStopReasons } from '../application/read-stop-reasons';
import { saveDockDoorCommand } from '../application/save-dock-door';
import { turnHeldVehicleAwayCommand } from '../application/turn-held-vehicle-away';
import { turnVehicleAwayCommand } from '../application/turn-vehicle-away';
import { moduleName, postgresSchema } from '../domain/name';
import {
  gateDockDoorSave,
  gateDockDoorView,
  gateDockSlotCancel,
  gateDockSlotEdit,
  gateDockSlotSave,
  gateDockSlotView,
  gateStopEdit,
  gateStopSave,
  gateStopView,
  gateVisitEdit,
  gateVisitSave,
  gateVisitView,
} from '../domain/permissions';
import type { GateDeps } from './deps';
import { activeBranch, signedIn, type GateRequest, type SignedIn } from './request';
import { GATE_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

const gateLogger = new Logger('gate');

/** Gate routes. Each holds a `gate.<menu>.<action>` key; a command runs at the active branch. */
@UseFilters(new WriteErrorFilter())
@Controller('gate')
export class GateController {
  constructor(@Inject(GATE_DEPS) private readonly deps: GateDeps) {}

  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }

  @Post('visits')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateVisitSave))
  async recordGateIn(@Req() request: GateRequest, @Body() body: unknown) {
    const { permissions: granted } = signedIn(request);
    const written = await this.runCommand(
      request,
      (branchId) => recordGateInCommand({ branchId, ports: this.deps.ports, granted }),
      body,
    );
    // The command accepted the body, so it parses.
    const { vehicleRef } = recordGateInSchema.parse(body);
    await this.tellVehicleArrived(request, { gateVisitId: written.data.gateVisitId, vehicleRef });
    return written;
  }

  /** The gate-in has committed; a failed notice must not turn it into an error. */
  private async tellVehicleArrived(
    request: GateRequest,
    visit: { readonly gateVisitId: string; readonly vehicleRef: string },
  ): Promise<void> {
    const principal = signedIn(request);
    const { gateVisitId, vehicleRef } = visit;
    try {
      await this.deps.ports.vehicleArrived?.({
        tenantId: principal.auth.tenantId,
        branchId: activeBranch(principal),
        gateVisitId,
        vehicleRef,
      });
    } catch (error) {
      gateLogger.warn(
        `Vehicle-arrived notice for gate visit ${gateVisitId} failed: ${String(error)}`,
      );
    }
  }

  @Post('visits/:id/gate-out')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateVisitEdit))
  async recordGateOut(@Req() request: GateRequest, @Param('id') id: string, @Body() body: unknown) {
    assertSameId(id, body, 'gateVisitId');
    return this.runCommand(request, (branchId) => recordGateOutCommand({ branchId }), body);
  }

  @Post('visits/:id/dock-door')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateVisitEdit))
  async assignDockDoor(
    @Req() request: GateRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameId(id, body, 'gateVisitId');
    return this.runCommand(request, (branchId) => assignDockDoorCommand({ branchId }), body);
  }

  /** Static segment before `:id`, so `on-site` is never read as a visit id. */
  @Get('visits/on-site')
  @RequirePermission(permissionKey(gateVisitView))
  async onSite(@Req() request: GateRequest, @Query() query: unknown) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readOnSiteVisits(this.reader(request), branchId, query) };
  }

  @Get('visits/:id')
  @RequirePermission(permissionKey(gateVisitView))
  async visit(@Req() request: GateRequest, @Param('id') id: string) {
    return { ['data']: await readGateVisit(this.reader(request), id) };
  }

  @Get('pass-register')
  @RequirePermission(permissionKey(gateVisitView))
  async passRegister(@Req() request: GateRequest, @Query() query: unknown) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readPassRegister(this.reader(request), branchId, query) };
  }

  @Post('stops')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateStopSave))
  async holdVehicle(@Req() request: GateRequest, @Body() body: unknown) {
    return this.runCommand(
      request,
      (branchId) => holdVehicleCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('stops/turn-away')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateStopEdit))
  async turnVehicleAway(@Req() request: GateRequest, @Body() body: unknown) {
    return this.runCommand(
      request,
      (branchId) => turnVehicleAwayCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('stops/:id/turn-away')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateStopEdit))
  async turnHeldVehicleAway(
    @Req() request: GateRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameId(id, body, 'gateStopId');
    return this.runCommand(
      request,
      (branchId) => turnHeldVehicleAwayCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Get('stops')
  @RequirePermission(permissionKey(gateStopView))
  async stops(@Req() request: GateRequest, @Query() query: unknown) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readGateStops(this.reader(request), branchId, query) };
  }

  @Get('stops/:id')
  @RequirePermission(permissionKey(gateStopView))
  async stop(@Req() request: GateRequest, @Param('id') id: string) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readGateStop(this.reader(request), branchId, id) };
  }

  @Get('stop-reasons')
  @RequirePermission(permissionKey(gateStopView))
  stopReasons() {
    return { ['data']: readStopReasons(this.deps.ports) };
  }

  @Post('dock-doors')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateDockDoorSave))
  async saveDockDoor(@Req() request: GateRequest, @Body() body: unknown) {
    return this.runCommand(
      request,
      (branchId) => saveDockDoorCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Get('dock-doors')
  @RequirePermission(permissionKey(gateDockDoorView))
  async dockDoors(@Req() request: GateRequest, @Query() query: unknown) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readDockDoors(this.reader(request), branchId, query) };
  }

  @Post('dock-slots')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateDockSlotSave))
  async bookDockSlot(@Req() request: GateRequest, @Body() body: unknown) {
    return this.runCommand(
      request,
      (branchId) => bookDockSlotCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('dock-slots/:id/change')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateDockSlotEdit))
  async changeDockSlot(
    @Req() request: GateRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameId(id, body, 'dockSlotId');
    return this.runCommand(
      request,
      (branchId) => changeDockSlotCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('dock-slots/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateDockSlotCancel))
  async cancelDockSlot(
    @Req() request: GateRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    assertSameId(id, body, 'dockSlotId');
    return this.runCommand(request, (branchId) => cancelDockSlotCommand({ branchId }), body);
  }

  @Get('dock-slots/:id')
  @RequirePermission(permissionKey(gateDockSlotView))
  async dockSlot(@Req() request: GateRequest, @Param('id') id: string) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readDockSlot(this.reader(request), branchId, id) };
  }

  @Get('dock-schedule')
  @RequirePermission(permissionKey(gateDockSlotView))
  async dockSchedule(@Req() request: GateRequest, @Query() query: unknown) {
    const branchId = activeBranch(signedIn(request));
    return { ['data']: await readDockSchedule(this.reader(request), branchId, query) };
  }

  private reader(request: GateRequest): GateReadCaller {
    return {
      db: this.deps.db,
      auth: signedIn(request).auth,
      resolver: this.deps.resolver,
      ports: this.deps.ports,
      branchClockOf: this.deps.branchClockOf,
    };
  }

  /** Runs a command at the principal's active branch. */
  private async runCommand<TInput, TResult>(
    request: GateRequest,
    command: (branchId: string) => CommandDefinition<TInput, TResult>,
    body: unknown,
  ) {
    const principal = signedIn(request);
    const branchId = activeBranch(principal);
    return executeCommand(await this.writeCaller(principal), command(branchId), body);
  }

  private async writeCaller(principal: SignedIn): Promise<WriteCaller> {
    return {
      db: this.deps.db,
      catalogue: this.deps.catalogue,
      resolver: this.deps.resolver,
      auth: principal.auth,
      granted: principal.permissions,
      scope: await this.deps.resolver.resolve(principal.auth),
      actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
    };
  }
}

/** The id in the URL is the record; a body that names another one is refused. */
function assertSameId(urlId: string, body: unknown, field: string): void {
  const bodyId = typeof body === 'object' && body !== null ? Reflect.get(body, field) : undefined;
  if (bodyId !== urlId) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field, message: 'The id in the address and in the body must be the same.' }],
    });
  }
}
