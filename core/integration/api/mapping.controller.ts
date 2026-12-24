import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readUnitMappings } from '../application/read-unit-mappings';
import { saveUnitMappingsCommand } from '../application/unit-mappings';
import { mappingSave, mappingView } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { assertSameIds, readerOf, type IntegrationRequest } from './request';
import { runCommand } from './run-command';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** The external system's code and decimals for each unit of a connection. */
@UseFilters(new WriteErrorFilter())
@Controller('integration/connections/:connectionId/unit-mappings')
export class MappingController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Get()
  @RequirePermission(permissionKey(mappingView))
  async read(@Req() request: IntegrationRequest, @Param('connectionId') connectionId: string) {
    return { ['data']: await readUnitMappings(readerOf(this.deps, request), connectionId) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(mappingSave))
  async save(
    @Req() request: IntegrationRequest,
    @Param('connectionId') connectionId: string,
    @Body() body: unknown,
  ) {
    assertSameIds(body, { connectionId });
    return runCommand(
      { deps: this.deps, request },
      saveUnitMappingsCommand({ ports: this.deps.ports }),
      body,
    );
  }
}
