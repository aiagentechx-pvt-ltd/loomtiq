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
import { executeCommand } from '@loomtiq/write';
import { acceptDeviationCommand } from '../application/accept-deviation';
import { addExtraLineCommand } from '../application/add-extra-line';
import { dispenseCommand } from '../application/dispense';
import { finishLineCommand } from '../application/finish-line';
import { returnLeftoverCommand } from '../application/return-leftover';
import { reportOutputCommand } from '../application/report-output';
import { reverseOrderPostingCommand } from '../application/reverse-order-posting';
import { requirePort } from '../application/refusal';
import { dispensingApprove, dispensingSave, orderEdit, outputSave } from '../domain/permissions';
import { writeCallerOf, type ProductionDeps } from './deps';
import { activeBranchOf, type ProductionRequest } from './request';
import { PRODUCTION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** What is done against a released order where it is made. The branch is the active one of the person. */
@UseFilters(new WriteErrorFilter())
@Controller('production/orders')
export class FloorController {
  constructor(@Inject(PRODUCTION_DEPS) private readonly deps: ProductionDeps) {}

  /** Consumes a weighed or counted quantity against one line. */
  @Post('dispense')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispensingSave))
  async dispense(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const branchId = activeBranchOf(request);
    const today = await requirePort(ports.businessDateOf, 'businessDateOf')(branchId);
    const command = dispenseCommand({ branchId, today, ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Accepts a new limit for a line, before the dispensing that needs it. */
  @Post('accept-deviation')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispensingApprove))
  async acceptDeviation(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = acceptDeviationCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Marks a line as finished. */
  @Post('finish-line')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispensingSave))
  async finishLine(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = finishLineCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Adds a line beyond the recipe. What it asks for is dispensed afterwards, like any other line. */
  @Post('extra-lines')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispensingSave))
  async addExtraLine(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = addExtraLineCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Takes stock that was brought and not used back to the store. */
  @Post('return-leftover')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(dispensingSave))
  async returnLeftover(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = returnLeftoverCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Brings what the order made into stock. */
  @Post('report-output')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(outputSave))
  async reportOutput(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const branchId = activeBranchOf(request);
    const today = await requirePort(ports.businessDateOf, 'businessDateOf')(branchId);
    const command = reportOutputCommand({ branchId, today, ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }

  /** Undoes one stock movement of the order with a second one. */
  @Post('reverse-posting')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(orderEdit))
  async reversePosting(@Req() request: ProductionRequest, @Body() body: unknown) {
    const { ports } = this.deps;
    const command = reverseOrderPostingCommand({ branchId: activeBranchOf(request), ports });
    return executeCommand(await writeCallerOf(this.deps, request), command, body);
  }
}
