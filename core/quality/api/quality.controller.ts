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
  Res,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  executeCommand,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCaller,
} from '@loomtiq/write';
import { assignInspectionRequestCommand } from '../application/assign-request';
import { decideDispositionCommand } from '../application/decide-disposition';
import { finishInspectionCommand } from '../application/finish-inspection';
import { finishUnitCommand } from '../application/finish-unit';
import { moveToInspectionCommand } from '../application/move-to-inspection';
import { readInspectionRun } from '../application/read-inspection-run';
import { readInspectionSetup } from '../application/read-inspection-setup';
import { readUnitLastResults } from '../application/read-unit-last-results';
import { readDefectPhoto } from '../application/read-defect-photo';
import { recordDefectCommand } from '../application/record-defect';
import { recordReceiptResultCommand } from '../application/record-receipt-result';
import { rejectReceiptCommand } from '../application/reject-receipt';
import { recordResultCommand } from '../application/record-result';
import { readRequest } from '../application/read-request';
import { readRequestFindings } from '../application/read-request-findings';
import { readAssignees } from '../application/read-assignees';
import { readWorklist, type QualityReader } from '../application/read-worklist';
import { readWorklistSummary } from '../application/read-worklist-summary';
import { removeSampleUnitCommand } from '../application/remove-sample-unit';
import { startInspectionCommand } from '../application/start-inspection';
import { voidResultLineCommand } from '../application/void-result-line';
import {
  dispositionSave,
  inspectionApprove,
  inspectionMoveSave,
  inspectionSave,
  inspectionView,
  requestAssign,
  requestView,
} from '../domain/permissions';
import type { QualityDeps } from './deps';
import { readerOf } from './read-session';
import { signedInWithBranch, type QualityRequest, type SignedIn } from './request';
import { QUALITY_DEPS } from './tokens';
import { sendPhoto, type PhotoResponse } from './send-photo';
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

  @Get('assignees')
  @RequirePermission(permissionKey(requestAssign))
  async assignees(@Req() request: QualityRequest) {
    return { ['data']: await readAssignees(this.reader(request)) };
  }

  @Get('worklist-summary')
  @RequirePermission(permissionKey(requestView))
  async worklistSummary(@Req() request: QualityRequest) {
    const principal = signedInWithBranch(request);
    const { businessDateOf, ports } = this.deps;
    if (businessDateOf === undefined) {
      throw new Error('The worklist summary needs the host to wire businessDateOf.');
    }
    if (ports.turnaroundWindowDays === undefined) {
      throw new Error('The worklist summary needs the host to wire turnaroundWindowDays.');
    }
    // Read before the read's own transaction opens, so that one request never holds two connections.
    const businessDate = await businessDateOf(principal.branchId);
    const windowDays = await ports.turnaroundWindowDays(principal.branchId);
    return {
      ['data']: await readWorklistSummary(this.reader(request), businessDate, windowDays),
    };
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
      mayApprove: principal.permissions.has(permissionKey(inspectionApprove)),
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

  @Post('receipt-results')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispositionSave))
  async recordReceiptResult(@Req() request: QualityRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    return executeCommand(
      await this.callerOf(principal),
      recordReceiptResultCommand({ branchId: principal.branchId }),
      body,
    );
  }

  @Post('receipt-rejections')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispositionSave))
  async rejectReceipt(@Req() request: QualityRequest, @Body() body: unknown) {
    const principal = signedInWithBranch(request);
    const businessDate = await this.deps.businessDateOf?.(principal.branchId);
    return executeCommand(
      await this.callerOf(principal),
      rejectReceiptCommand({
        branchId: principal.branchId,
        ports: this.deps.ports,
        ...(businessDate === undefined ? {} : { businessDate }),
      }),
      body,
    );
  }

  @Post('requests/:requestId/assignment')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(requestAssign))
  async assign(
    @Req() request: QualityRequest,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameRequestId(body, requestId);
    return executeCommand(
      await this.callerOf(principal),
      assignInspectionRequestCommand({ branchId: principal.branchId, ports: this.deps.ports }),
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
    return executeCommand(
      await this.callerOf(principal),
      moveToInspectionCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Get('inspection-setup')
  @RequirePermission(permissionKey(inspectionView))
  inspectionSetup() {
    return { ['data']: readInspectionSetup(this.deps.ports) };
  }

  @Get('unit-last-results')
  @RequirePermission(permissionKey(inspectionView))
  async unitLastResults(@Req() request: QualityRequest, @Query() query: unknown) {
    return { ['data']: await readUnitLastResults(this.reader(request), query) };
  }

  @Get('requests/:requestId/inspection')
  @RequirePermission(permissionKey(inspectionView))
  async inspectionRun(@Req() request: QualityRequest, @Param('requestId') requestId: string) {
    return { ['data']: await readInspectionRun(this.reader(request), requestId) };
  }

  @Post('requests/:requestId/inspection/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async startInspection(
    @Req() request: QualityRequest,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameRequestId(body, requestId);
    return executeCommand(
      await this.callerOf(principal),
      startInspectionCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('inspection-units/:inspectionUnitId/results')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async recordResult(
    @Req() request: QualityRequest,
    @Param('inspectionUnitId') inspectionUnitId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameUnitId(body, inspectionUnitId);
    return executeCommand(
      await this.callerOf(principal),
      recordResultCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('inspection-units/:inspectionUnitId/defects')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async recordDefect(
    @Req() request: QualityRequest,
    @Param('inspectionUnitId') inspectionUnitId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameUnitId(body, inspectionUnitId);
    return executeCommand(
      await this.callerOf(principal),
      recordDefectCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  /** Sends the bytes of one photo with the shared headers of a stored file, never a link to it. */
  @Get('inspection-units/:inspectionUnitId/defects/:lineId/photos/:fileId')
  @RequirePermission(permissionKey(inspectionView))
  async defectPhoto(
    @Req() request: QualityRequest,
    @Param() address: unknown,
    @Res() response: PhotoResponse,
  ): Promise<void> {
    const { storage } = this.deps;
    if (!storage) {
      throw new Error('Reading a photo needs the storage option, and the host did not pass it.');
    }
    sendPhoto(response, await readDefectPhoto(this.reader(request), storage, address));
  }

  @Post('inspection-units/:inspectionUnitId/voids')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async voidResultLine(
    @Req() request: QualityRequest,
    @Param('inspectionUnitId') inspectionUnitId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameUnitId(body, inspectionUnitId);
    return executeCommand(
      await this.callerOf(principal),
      voidResultLineCommand({ branchId: principal.branchId }),
      body,
    );
  }

  @Post('inspection-units/:inspectionUnitId/sample-removal')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async removeSampleUnit(
    @Req() request: QualityRequest,
    @Param('inspectionUnitId') inspectionUnitId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameUnitId(body, inspectionUnitId);
    return executeCommand(
      await this.callerOf(principal),
      removeSampleUnitCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('inspection-units/:inspectionUnitId/finish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async finishUnit(
    @Req() request: QualityRequest,
    @Param('inspectionUnitId') inspectionUnitId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameUnitId(body, inspectionUnitId);
    return executeCommand(
      await this.callerOf(principal),
      finishUnitCommand({ branchId: principal.branchId, ports: this.deps.ports }),
      body,
    );
  }

  @Post('requests/:requestId/inspection/finish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(inspectionSave))
  async finishInspection(
    @Req() request: QualityRequest,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    const principal = signedInWithBranch(request);
    requireSameRequestId(body, requestId);
    const businessDate = await this.deps.businessDateOf?.(principal.branchId);
    return executeCommand(
      await this.callerOf(principal),
      finishInspectionCommand({
        branchId: principal.branchId,
        ports: this.deps.ports,
        ...(businessDate === undefined ? {} : { businessDate }),
      }),
      body,
    );
  }

  private async callerOf(principal: SignedIn): Promise<WriteCaller> {
    const { db, resolver, catalogue } = this.deps;
    return {
      db,
      catalogue,
      resolver,
      auth: principal.auth,
      granted: principal.permissions,
      scope: await resolver.resolve(principal.auth),
      actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
    };
  }

  private reader(request: QualityRequest): QualityReader {
    return readerOf(signedInWithBranch(request), this.deps);
  }
}

function bodyField(body: unknown, field: string): unknown {
  return typeof body === 'object' && body !== null ? Reflect.get(body, field) : undefined;
}

function requireSameRequestId(body: unknown, requestId: string): void {
  if (bodyField(body, 'requestId') !== requestId) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [
        { field: 'requestId', message: 'The request id in the address and the body differ.' },
      ],
    });
  }
}

function requireSameUnitId(body: unknown, inspectionUnitId: string): void {
  if (bodyField(body, 'inspectionUnitId') !== inspectionUnitId) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [
        {
          field: 'inspectionUnitId',
          message: 'The inspection unit id in the address and the body differ.',
        },
      ],
    });
  }
}
