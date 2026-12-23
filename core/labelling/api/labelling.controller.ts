import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import { printLabels } from '../application/print-labels';
import { printNewPalletLabels } from '../application/print-new-pallet-labels';
import { reprintLabels } from '../application/reprint-labels';
import { readPrinters } from '../application/read-printers';
import { readPrintJobs } from '../application/read-print-jobs';
import { readReprintReasons } from '../application/read-reprint-reasons';
import { savePrinterCommand } from '../application/save-printer';
import { moduleName, postgresSchema } from '../domain/name';
import { printerSave, printerView, printSave, reprintSave } from '../domain/permissions';
import type { LabellingDeps } from './deps';
import { activeBranch, signedIn, type LabellingRequest, type SignedIn } from './request';
import { LABELLING_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** Labelling routes. Each holds a `labelling.<screen>.<action>` key; printers are those of the active branch. */
@UseFilters(new WriteErrorFilter())
@Controller('labelling')
export class LabellingController {
  constructor(@Inject(LABELLING_DEPS) private readonly deps: LabellingDeps) {}

  @Get()
  status(): { module: string; schema: string } {
    return { module: moduleName, schema: postgresSchema };
  }

  @Get('printers')
  @RequirePermission(permissionKey(printerView))
  async printers(@Req() request: LabellingRequest) {
    const principal = signedIn(request);
    const reader = {
      db: this.deps.db,
      auth: principal.auth,
      resolver: this.deps.resolver,
      branchId: activeBranch(principal),
    };
    return { ['data']: await readPrinters(reader) };
  }

  /** Printed labels of the active branch, newest job first, a page at a time. */
  @Get('jobs')
  @RequirePermission(permissionKey(printerView))
  async jobs(@Req() request: LabellingRequest, @Query() query: unknown) {
    const principal = signedIn(request);
    const reader = {
      db: this.deps.db,
      auth: principal.auth,
      resolver: this.deps.resolver,
      branchId: activeBranch(principal),
      personNames: this.deps.ports.personNames,
      reprintReasonLabels: this.deps.ports.reprintReasonLabels,
    };
    return { ['data']: await readPrintJobs(reader, query) };
  }

  /** The reasons the pack lists for a reprint. */
  @Get('reprint-reasons')
  @RequirePermission(permissionKey(reprintSave))
  reprintReasons() {
    return {
      ['data']: readReprintReasons(
        this.deps.ports.reprintReasons,
        this.deps.ports.reprintReasonLabels,
      ),
    };
  }

  /** Registers a printer (no `printerId`) or changes one at the version read. */
  @Post('printers')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(printerSave))
  async savePrinter(@Req() request: LabellingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const command = savePrinterCommand({
      branchId: activeBranch(principal),
      allowedNetworks: this.deps.ports.allowedNetworks,
    });
    return executeCommand(await this.writeCaller(principal), command, body);
  }

  /** Prints first-time labels on a printer of the active branch and logs the job. */
  @Post('print')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(printSave))
  async print(@Req() request: LabellingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = { branchId: activeBranch(principal), ports: this.deps.ports };
    return printLabels(await this.writeCaller(principal), options, body);
  }

  /** Prints labels again with a reason from the pack, linked to the first print of each. */
  @Post('reprint')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(reprintSave))
  async reprint(@Req() request: LabellingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = { branchId: activeBranch(principal), ports: this.deps.ports };
    return reprintLabels(await this.writeCaller(principal), options, body);
  }

  /** Issues new pallet codes from the numbering series and prints them; a failed send keeps the codes. */
  @Post('new-pallet-labels')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(printSave))
  async newPalletLabels(@Req() request: LabellingRequest, @Body() body: unknown) {
    const principal = signedIn(request);
    const options = { branchId: activeBranch(principal), ports: this.deps.ports };
    return printNewPalletLabels(await this.writeCaller(principal), options, body);
  }

  private async writeCaller(principal: SignedIn): Promise<WriteCaller> {
    const { auth, loginId } = principal;
    const { db, catalogue, resolver } = this.deps;
    return {
      db,
      catalogue,
      resolver,
      auth,
      granted: principal.permissions,
      scope: await resolver.resolve(auth),
      actor: { type: 'user', id: auth.userId, label: loginId },
    };
  }
}
