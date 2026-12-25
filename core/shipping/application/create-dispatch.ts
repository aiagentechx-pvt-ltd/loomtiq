import { randomUUID } from 'node:crypto';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  createDispatchSchema,
  dispatchResultSchema,
  documentNumberErrors,
  type CreateDispatchInput,
  type DispatchResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { allocate, NumberingError } from '@loomtiq/numbering';
import type { ResolvedScope } from '@loomtiq/tenancy';
import {
  isUniqueViolationOn,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
} from '@loomtiq/write';
import { dispatchSave } from '../domain/permissions';
import {
  DISPATCH_NUMBER_INDEX,
  DISPATCH_PASS_NUMBER_INDEX,
  findOpenDispatchTargets,
  insertDispatch,
  insertDispatchLines,
  type NewDispatch,
} from '../infra/dispatch-repository';
import { assertLifeLeft, leavingKeysOfLines } from './dispatch-life-check';
import {
  assertKeyCount,
  assertNotOnOtherDispatches,
  checkLines,
  describeLines,
  openTargetsAsk,
  snapshotRows,
} from './dispatch-lines';
import type { ShippingPorts } from './ports';
import { refuseWith } from './refusal';

const DISPATCH_NUMBER = 'dispatch';
const GATE_PASS_NUMBER = 'gate_pass';
const PASS_CODE_PREFIX = 'dp-';
const NO_NUMBER_SERIES = 'The company has no number series for this document type.';

/** What a command factory closes over: the request's branch, never a body field. */
export interface CreateDispatchOptions {
  readonly branchId: string;
  readonly ports: ShippingPorts;
  /**
   * The branch's business date as the host works it out; a body never decides it. It is read before
   * the command starts, because the host may need a database connection of its own for it.
   */
  readonly businessDate: string;
}

/** The command's branch is the principal's active branch; it must be one the principal may use. */
export function assertBranchInScope(scope: ResolvedScope, branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Branch ${branchId} is not in your scope.`,
    );
  }
}

/** A missing series refuses the command, so nothing is stored. */
async function allocateNumber(
  tx: AppDatabase,
  ask: { companyId: string; documentType: string },
): Promise<string> {
  try {
    return (await allocate(tx, ask)).number;
  } catch (error) {
    if (error instanceof NumberingError && error.code === 'series_not_found') {
      throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
        fields: [{ field: 'number', message: `${NO_NUMBER_SERIES} (${ask.documentType})` }],
      });
    }
    throw error;
  }
}

/** Two number series can print one number, so a number another dispatch holds is refused by name. */
async function insertDispatchOrRefuse(tx: AppDatabase, row: NewDispatch): Promise<string> {
  try {
    return await insertDispatch(tx, row);
  } catch (error) {
    if (isUniqueViolationOn(error, DISPATCH_NUMBER_INDEX)) {
      refuseWith(documentNumberErrors.numberTaken, 'number', `${DISPATCH_NUMBER} ${row.number}`);
    }
    if (isUniqueViolationOn(error, DISPATCH_PASS_NUMBER_INDEX)) {
      refuseWith(
        documentNumberErrors.numberTaken,
        'number',
        `${GATE_PASS_NUMBER} ${row.passNumber}`,
      );
    }
    throw error;
  }
}

function auditRow(
  dispatchId: string,
  fields: { number: string; passNumber: string; lineCount: number; unitCount: number },
  branchId: string,
): AuditedRow {
  return {
    entity: 'dispatch',
    entityId: dispatchId,
    action: 'insert',
    branchId,
    fields: [
      { field: 'number', after: fields.number },
      { field: 'pass_number', after: fields.passNumber },
      { field: 'line_count', after: fields.lineCount },
      { field: 'unit_count', after: fields.unitCount },
    ],
  };
}

export function createDispatchCommand(
  options: CreateDispatchOptions,
): CommandDefinition<CreateDispatchInput, DispatchResult> {
  const { branchId, ports, businessDate } = options;
  return {
    module: 'shipping',
    name: 'create_dispatch',
    permission: { kind: 'catalogue', key: permissionKey(dispatchSave) },
    schema: createDispatchSchema,
    commandId: (input) => input.commandId,
    resultSchema: dispatchResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, branchId);
      const facts = await describeLines({ tx, scope }, options, input.lines);
      const checked = checkLines(input.lines, { branchId, facts });
      assertKeyCount(checked);
      await assertLifeLeft(
        { tx, stamp },
        { branchId, ports, day: businessDate },
        leavingKeysOfLines(checked),
      );
      assertNotOnOtherDispatches(
        checked,
        await findOpenDispatchTargets(tx, openTargetsAsk(checked)),
      );
      const companyId = await ports.companyOfBranch(tx, branchId);
      const number = await allocateNumber(tx, { companyId, documentType: DISPATCH_NUMBER });
      const passNumber = await allocateNumber(tx, { companyId, documentType: GATE_PASS_NUMBER });
      const passCode = `${PASS_CODE_PREFIX}${randomUUID()}`;
      const dispatchId = await insertDispatchOrRefuse(tx, {
        branchId,
        number,
        businessDate,
        customerName: input.customerName,
        customerReference: input.customerReference,
        destination: input.destination,
        vehicleRef: input.vehicleRef,
        driverName: input.driverName,
        sealRef: input.sealRef,
        deliveryNoteRef: input.deliveryNoteRef,
        passNumber,
        passCode,
        stamp,
      });
      const rows = snapshotRows(checked);
      await insertDispatchLines(tx, { dispatchId, branchId, stamp, lines: rows });
      const unitCount = checked.filter((line) => line.kind === 'unit').length;
      return {
        result: { commandId: input.commandId, dispatchId, number, passNumber, passCode },
        auditedRows: [
          auditRow(dispatchId, { number, passNumber, lineCount: rows.length, unitCount }, branchId),
        ],
      };
    },
  };
}
