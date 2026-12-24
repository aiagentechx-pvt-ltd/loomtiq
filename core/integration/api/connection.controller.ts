import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  createConnectionCommand,
  editConnectionCommand,
  setConnectionStateCommand,
} from '../application/connections';
import { testConnection } from '../application/connection-test';
import { readConnections, type IntegrationReadCaller } from '../application/read-connections';
import { switchFlowCommand } from '../application/switch-flow';
import { connectionSave, connectionView } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { activeBranch, assertSameIds, signedIn, type IntegrationRequest } from './request';
import { runCommand } from './run-command';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Setup of a branch's connection. A new one is for the active branch; a change finds it by its id. */
@UseFilters(new WriteErrorFilter())
@Controller('integration/connections')
export class ConnectionController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Get()
  @RequirePermission(permissionKey(connectionView))
  async list(@Req() request: IntegrationRequest) {
    return { ['data']: await readConnections(this.reader(request)) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(connectionSave))
  async create(@Req() request: IntegrationRequest, @Body() body: unknown) {
    const branchId = activeBranch(signedIn(request));
    return runCommand(
      { deps: this.deps, request },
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
    return runCommand(
      { deps: this.deps, request },
      editConnectionCommand({ ports: this.deps.ports }),
      body,
    );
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
    return runCommand({ deps: this.deps, request }, setConnectionStateCommand(), body);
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
    return runCommand(
      { deps: this.deps, request },
      switchFlowCommand({ ports: this.deps.ports }),
      body,
    );
  }

  /** Tries the connection and changes nothing. It reaches the other system, so it needs the save key. */
  @Post(':connectionId/test')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(connectionSave))
  async test(
    @Req() request: IntegrationRequest,
    @Param('connectionId', ParseUUIDPipe) connectionId: string,
  ) {
    return { ['data']: await testConnection(this.reader(request), connectionId) };
  }

  private reader(request: IntegrationRequest): IntegrationReadCaller {
    const { db, resolver, ports } = this.deps;
    return { db, resolver, ports, auth: signedIn(request).auth };
  }
}
