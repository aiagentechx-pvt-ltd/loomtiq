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
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  createConnectionCommand,
  editConnectionCommand,
  setConnectionStateCommand,
} from '../application/connections';
import { switchFlowCommand } from '../application/switch-flow';
import { connectionSave } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { activeBranch, assertSameIds, signedIn, type IntegrationRequest } from './request';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Setup of a branch's connection. A new one is for the active branch; a change finds it by its id. */
@UseFilters(new WriteErrorFilter())
@Controller('integration/connections')
export class ConnectionController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(connectionSave))
  async create(@Req() request: IntegrationRequest, @Body() body: unknown) {
    const branchId = activeBranch(signedIn(request));
    return this.runCommand(
      request,
      createConnectionCommand({ branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post(':connectionId')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(connectionSave))
  async edit(
    @Req() request: IntegrationRequest,
    @Param('connectionId') connectionId: string,
    @Body() body: unknown,
  ) {
    assertSameIds(body, { connectionId });
    return this.runCommand(request, editConnectionCommand({ ports: this.deps.ports }), body);
  }

  @Post(':connectionId/state')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(connectionSave))
  async setState(
    @Req() request: IntegrationRequest,
    @Param('connectionId') connectionId: string,
    @Body() body: unknown,
  ) {
    assertSameIds(body, { connectionId });
    return this.runCommand(request, setConnectionStateCommand(), body);
  }

  @Post(':connectionId/flows/:flowKey')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(connectionSave))
  async switchFlow(
    @Req() request: IntegrationRequest,
    @Param() address: Record<string, string>,
    @Body() body: unknown,
  ) {
    assertSameIds(body, address);
    return this.runCommand(request, switchFlowCommand({ ports: this.deps.ports }), body);
  }

  private async runCommand<TInput, TResult>(
    request: IntegrationRequest,
    command: CommandDefinition<TInput, TResult>,
    body: unknown,
  ) {
    const principal = signedIn(request);
    const { db, catalogue, resolver } = this.deps;
    return executeCommand(
      {
        db,
        catalogue,
        resolver,
        auth: principal.auth,
        granted: principal.permissions,
        scope: await resolver.resolve(principal.auth),
        actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
      },
      command,
      body,
    );
  }
}
