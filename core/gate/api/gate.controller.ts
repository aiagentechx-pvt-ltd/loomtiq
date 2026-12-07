import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import { recordGateInCommand } from '../application/gate-in';
import { moduleName, postgresSchema } from '../domain/name';
import { gateVisitSave } from '../domain/permissions';
import type { GateDeps } from './deps';
import { activeBranch, signedIn, type GateRequest } from './request';
import { GATE_DEPS } from './tokens';

/** Gate routes. Each holds a `gate.visit.<action>` key; a command runs at the active branch. */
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
    const principal = signedIn(request);
    const branchId = activeBranch(principal);
    const caller: WriteCaller = {
      db: this.deps.db,
      catalogue: this.deps.catalogue,
      resolver: this.deps.resolver,
      auth: principal.auth,
      granted: principal.permissions,
      scope: await this.deps.resolver.resolve(principal.auth),
      actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
    };
    return executeCommand(caller, recordGateInCommand({ branchId, ports: this.deps.ports }), body);
  }
}
