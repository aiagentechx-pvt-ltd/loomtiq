import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import {
  executeCommand,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
} from '@loomtiq/write';
import { cancelDispatchCommand } from '../application/cancel-dispatch';
import { createDispatchCommand, type CreateDispatchOptions } from '../application/create-dispatch';
import { recordDispatchGateOutCommand } from '../application/dispatch-gate-out';
import type { ShippingReader } from '../application/read-deps';
import {
  lookupDispatch,
  readDispatch,
  readDispatches,
  readReadyDispatchesOfStock,
} from '../application/read-dispatches';
import { dispatchSave, dispatchView, gateOutSave } from '../domain/permissions';
import type { ShippingDeps } from './deps';
import { signedInWithBranch, type ShippingRequest } from './request';
import { SHIPPING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('shipping')
export class ShippingController {
  constructor(@Inject(SHIPPING_DEPS) private readonly deps: ShippingDeps) {}

  @Post('dispatches')
  @RequirePermission(permissionKey(dispatchSave))
  async create(@Req() request: ShippingRequest, @Body() body: unknown) {
    return this.run(request, createDispatchCommand(await this.optionsFor(request)), body);
  }

  @Get('dispatches')
  @RequirePermission(permissionKey(dispatchView))
  async list(@Req() request: ShippingRequest, @Query() query: unknown) {
    return { ['data']: await readDispatches(this.reader(request), query) };
  }

  // Declared before `:dispatchId`, or "lookup" would be taken as a dispatch id.
  @Get('dispatches/lookup')
  @RequirePermission(permissionKey(gateOutSave))
  async lookup(@Req() request: ShippingRequest, @Query() query: unknown) {
    return { ['data']: await lookupDispatch(this.reader(request), query) };
  }

  // Declared before `:dispatchId`, as `lookup` is.
  @Get('dispatches/by-stock-key')
  @RequirePermission(permissionKey(dispatchView))
  async readyDispatchesOfStock(@Req() request: ShippingRequest, @Query() query: unknown) {
    return { ['data']: await readReadyDispatchesOfStock(this.reader(request), query) };
  }

  @Get('dispatches/:dispatchId')
  @RequirePermission(permissionKey(dispatchView))
  async sheet(@Req() request: ShippingRequest, @Param('dispatchId') dispatchId: string) {
    const found = await readDispatch(this.reader(request), dispatchId);
    if (found === null) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound), {
        fields: [{ field: 'dispatchId', message: `Dispatch ${dispatchId} was not found.` }],
      });
    }
    return { ['data']: found };
  }

  @Post('dispatches/gate-out')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(gateOutSave))
  async gateOut(@Req() request: ShippingRequest, @Body() body: unknown) {
    return this.run(request, recordDispatchGateOutCommand(await this.optionsFor(request)), body);
  }

  @Post('dispatches/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispatchSave))
  async cancel(@Req() request: ShippingRequest, @Body() body: unknown) {
    const { branchId } = signedInWithBranch(request);
    return this.run(request, cancelDispatchCommand({ branchId }), body);
  }

  /**
   * The command factories close over the request's active branch, never a body field. The business
   * date is read here, before the transaction, because the host reads it over its own connection.
   */
  private async optionsFor(request: ShippingRequest): Promise<CreateDispatchOptions> {
    const { ports, businessDateOf } = this.deps;
    const { branchId } = signedInWithBranch(request);
    return { branchId, ports, businessDate: await businessDateOf(branchId) };
  }

  private async run<TInput, TResult>(
    request: ShippingRequest,
    command: CommandDefinition<TInput, TResult>,
    body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    const { db, resolver, catalogue } = this.deps;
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

  private reader(request: ShippingRequest): ShippingReader {
    const principal = signedInWithBranch(request);
    const { db, resolver, personNames, branchNames } = this.deps;
    return { db, auth: principal.auth, resolver, personNames, branchNames };
  }
}
