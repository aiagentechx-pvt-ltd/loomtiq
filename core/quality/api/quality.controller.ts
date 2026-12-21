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
import { withScopedTransaction } from '@loomtiq/tenancy';
import { executeCommand, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { decideDispositionCommand } from '../application/decide-disposition';
import { moveToInspectionCommand } from '../application/move-to-inspection';
import { readRequest } from '../application/read-request';
import { readRequestFindings } from '../application/read-request-findings';
import { readWorklist, type QualityReader } from '../application/read-worklist';
import { dispositionSave, inspectionMoveSave, requestView } from '../domain/permissions';
import type { QualityDeps } from './deps';
import { signedInWithBranch, type QualityRequest } from './request';
import { QUALITY_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

@UseFilters(new WriteErrorFilter())
@Controller('quality')
export class QualityController {
  constructor(@Inject(QUALITY_DEPS) private readonly deps: QualityDeps) {}

  @Get('worklist')
  @RequirePermission(permissionKey(requestView))
  async worklist(@Req() request: QualityRequest, @Query() query: unknown) {
    return { ['data']: await readWorklist(this.reader(request), query) };
  }

  @Get('requests/:requestId')
  @RequirePermission(permissionKey(requestView))
  async request(@Req() request: QualityRequest, @Param('requestId') requestId: string) {
    return { ['data']: await readRequest(this.reader(request), requestId) };
  }

  @Get('requests/:requestId/findings')
  @RequirePermission(permissionKey(requestView))
  async findings(@Req() request: QualityRequest, @Param('requestId') requestId: string) {
    return { ['data']: await readRequestFindings(this.reader(request), requestId) };
  }

  @Post('requests/:requestId/disposition')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispositionSave))
  async decide(
    @Req() request: QualityRequest,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameRequestId(body, requestId);
    const { db, resolver, catalogue, ports, businessDateOf } = this.deps;
    const companyId = await withScopedTransaction(db, principal.auth, resolver, (tx) =>
      ports.companyOfBranch(tx, principal.branchId),
    );
    const businessDate = await businessDateOf?.(principal.branchId);
    const command = decideDispositionCommand({
      branchId: principal.branchId,
      companyId,
      ports,
      ...(businessDate === undefined ? {} : { businessDate }),
    });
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

  @Post('requests/:requestId/move-to-inspection')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionMoveSave))
  async moveToInspection(
    @Req() request: QualityRequest,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameRequestId(body, requestId);
    const { db, resolver, catalogue, ports } = this.deps;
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
      moveToInspectionCommand({ branchId: principal.branchId, ports }),
      body,
    );
  }

  private reader(request: QualityRequest): QualityReader {
    const principal = signedInWithBranch(request);
    return {
      db: this.deps.db,
      auth: principal.auth,
      resolver: this.deps.resolver,
      branchId: principal.branchId,
      ports: this.deps.ports,
    };
  }
}

function bodyRequestId(body: unknown): unknown {
  return typeof body === 'object' && body !== null ? Reflect.get(body, 'requestId') : undefined;
}

function requireSameRequestId(body: unknown, requestId: string): void {
  if (bodyRequestId(body) !== requestId) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [
        { field: 'requestId', message: 'The request id in the address and the body differ.' },
      ],
    });
  }
}
