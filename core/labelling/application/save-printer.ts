import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  labellingErrors,
  printerSchema,
  savePrinterCommandSchema,
  type Printer,
  type SavePrinterCommand,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { assertPrinterAddress, PrintRefusedError } from '@loomtiq/print';
import type { ResolvedScope } from '@loomtiq/tenancy';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { printerSave } from '../domain/permissions';
import {
  findPrinter,
  insertPrinter,
  updatePrinter,
  type PrinterRecord,
  type PrinterValues,
} from '../infra/printer-repository';
import type { AllowedNetworks } from './ports';
import { printerOf } from './read-printers';
import { LabellingRefusal } from './refusal';

/** What the command factory closes over: the request's branch and the deployment's networks, never body fields. */
export interface SavePrinterOptions {
  readonly branchId: string;
  readonly allowedNetworks: AllowedNetworks;
}

type Outcome = { result: Printer; auditedRows: AuditedRow[] };

const ENTITY = 'printer';
const AUDITED_FIELDS = [
  ['name', 'name'],
  ['host', 'host'],
  ['dpi', 'dpi'],
  ['label_width_mm', 'labelWidthMm'],
  ['label_height_mm', 'labelHeightMm'],
  ['active', 'active'],
] as const;
const nameTaken = 'This branch already has a printer with this name.';
const versionForNew = 'A new printer has no version yet. Send no version.';
const versionMissing = 'This printer exists. Read it and send its version.';

function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

function versionConflict(current: PrinterRecord): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: printerOf(current),
    },
  });
}

export function assertBranchInScope(scope: ResolvedScope, branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(AuthErrorCode.outsideScope, `Branch ${branchId} is not in your scope.`);
  }
}

/** ADR-0033 D3: the address must be in the deployment's networks and not in a refused range. */
function assertAllowedAddress(host: string, allowedNetworks: AllowedNetworks): void {
  try {
    assertPrinterAddress({ host }, allowedNetworks());
  } catch (error) {
    if (!(error instanceof PrintRefusedError)) {
      throw error;
    }
    const refusal =
      error.code === 'printing_not_configured'
        ? labellingErrors.printingNotConfigured
        : labellingErrors.printerAddressNotAllowed;
    throw new LabellingRefusal(refusal, 'host', host);
  }
}

/**
 * Switching a printer off at its stored address only narrows what the server can reach, so it
 * needs no check: a printer outside narrowed networks, or with printing not set up, can still be
 * switched off. Every other save is checked.
 */
function isSwitchOffAtSameAddress(input: SavePrinterCommand, current: PrinterRecord): boolean {
  return !input.active && input.host === current.host;
}

function valuesOf(input: SavePrinterCommand): PrinterValues {
  return {
    name: input.name,
    host: input.host,
    dpi: input.dpi,
    labelWidthMm: input.labelWidthMm,
    labelHeightMm: input.labelHeightMm,
    active: input.active,
  };
}

/** One audit row of the printer: each field's new value, and its old one on a change. */
function auditedPrinter(
  target: { id: string; branchId: string },
  after: PrinterValues,
  before: PrinterValues | null,
): AuditedRow {
  const fields = AUDITED_FIELDS.map(([field, key]) => ({
    field,
    after: after[key],
    ...(before === null ? {} : { before: before[key] }),
  }));
  const action = before === null ? 'insert' : 'update';
  return { entity: ENTITY, entityId: target.id, action, branchId: target.branchId, fields };
}

async function registerPrinter(
  tx: AppDatabase,
  save: { input: SavePrinterCommand; options: SavePrinterOptions; stamp: WriteStamp },
): Promise<Outcome> {
  const { input, options, stamp } = save;
  const { branchId } = options;
  assertAllowedAddress(input.host, options.allowedNetworks);
  if (input.expectedVersion !== null) {
    throw invalid('expectedVersion', versionForNew);
  }
  const id = uuidv7();
  const values = valuesOf(input);
  if ((await insertPrinter(tx, { id, branchId, values, stamp })) === 'name_taken') {
    throw invalid('name', nameTaken);
  }
  return {
    result: printerOf({ id, version: 1, ...values }),
    auditedRows: [auditedPrinter({ id, branchId }, values, null)],
  };
}

async function changePrinter(
  tx: AppDatabase,
  save: {
    input: SavePrinterCommand;
    options: SavePrinterOptions;
    printerId: string;
    stamp: WriteStamp;
  },
): Promise<Outcome> {
  const { input, options, printerId, stamp } = save;
  const { branchId } = options;
  const current = await findPrinter(tx, { branchId, printerId });
  if (current === null) {
    throw new LabellingRefusal(labellingErrors.printerNotFound, 'printerId', printerId);
  }
  if (!isSwitchOffAtSameAddress(input, current)) {
    assertAllowedAddress(input.host, options.allowedNetworks);
  }
  if (input.expectedVersion === null) {
    throw invalid('expectedVersion', versionMissing);
  }
  if (current.version !== input.expectedVersion) {
    throw versionConflict(current);
  }
  const values = valuesOf(input);
  const written = await updatePrinter(tx, { current, values, stamp });
  if (written === 'name_taken') {
    throw invalid('name', nameTaken);
  }
  if (written === 'conflict') {
    throw versionConflict(current);
  }
  return {
    result: printerOf({ id: current.id, version: current.version + 1, ...values }),
    auditedRows: [auditedPrinter({ id: current.id, branchId }, values, current)],
  };
}

/** Registers a printer of the active branch, or changes or switches off one, at the version read. */
export function savePrinterCommand(
  options: SavePrinterOptions,
): CommandDefinition<SavePrinterCommand, Printer> {
  return {
    module: 'labelling',
    name: 'save_printer',
    permission: { kind: 'catalogue', key: permissionKey(printerSave) },
    schema: savePrinterCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: printerSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      return input.printerId === null
        ? registerPrinter(tx, { input, options, stamp })
        : changePrinter(tx, { input, options, printerId: input.printerId, stamp });
    },
  };
}
