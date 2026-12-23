import { randomUUID } from 'node:crypto';
import { permissionKey } from '@loomtiq/auth';
import {
  documentNumberErrors,
  gatePassErrors,
  gatePassResultSchema,
  issueGatePassSchema,
  type expectedReceiptStatuses,
  type GatePassResult,
  type IssueGatePassInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { allocate } from '@loomtiq/numbering';
import { isUniqueViolationOn, type AuditedRow, type CommandDefinition } from '@loomtiq/write';
import { gatePassSave } from '../domain/permissions';
import { findExpectedReceiptForUpdate } from '../infra/expected-receipt-repository';
import {
  GATE_PASS_EXPECTED_RECEIPT_INDEX,
  GATE_PASS_NUMBER_INDEX,
  insertGatePass,
  type NewGatePass,
} from '../infra/gate-pass-repository';
import { assertBranchInScope, notFound, refuseWith } from './errors';
import type { PurchasingCommandOptions } from './options';
import { assertOwnReceipt, submitterOf } from './supplier-party';

const SUBMITTED = 'submitted' satisfies (typeof expectedReceiptStatuses)[number];
const GATE_PASS_NUMBER = 'gate_pass';
const PASS_CODE_PREFIX = 'gp-';
const EXPECTED_RECEIPT_FIELD = 'expectedReceiptId';

/**
 * Two issues for one expected receipt can race, so its unique index decides, not a read before the
 * write. Two number series can print one number, so a number another pass holds is refused by name.
 */
async function insertPassOrRefuse(tx: AppDatabase, pass: NewGatePass): Promise<string> {
  try {
    return await insertGatePass(tx, pass);
  } catch (error) {
    if (isUniqueViolationOn(error, GATE_PASS_EXPECTED_RECEIPT_INDEX)) {
      refuseWith(
        gatePassErrors.gatePassAlreadyIssued,
        EXPECTED_RECEIPT_FIELD,
        pass.expectedReceiptId,
      );
    }
    if (isUniqueViolationOn(error, GATE_PASS_NUMBER_INDEX)) {
      refuseWith(documentNumberErrors.numberTaken, 'number', `${GATE_PASS_NUMBER} ${pass.number}`);
    }
    throw error;
  }
}

function passAuditRow(gatePassId: string, pass: NewGatePass): AuditedRow {
  return {
    entity: 'gate_pass',
    entityId: gatePassId,
    action: 'insert',
    branchId: pass.branchId,
    fields: [
      { field: 'expected_receipt_id', after: pass.expectedReceiptId },
      { field: 'number', after: pass.number },
      { field: 'vehicle_ref', after: pass.vehicleRef },
      { field: 'driver_name', after: pass.driverName },
      { field: 'seal_ref', after: pass.sealRef },
      { field: 'issued_by_kind', after: pass.issuedBy.kind },
    ],
  };
}

export function issueGatePassCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<IssueGatePassInput, GatePassResult> {
  return {
    module: 'purchasing',
    name: 'issue_gate_pass',
    permission: { kind: 'catalogue', key: permissionKey(gatePassSave) },
    schema: issueGatePassSchema,
    commandId: (input) => input.commandId,
    resultSchema: gatePassResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      assertBranchInScope(scope, options.branchId);
      const receipt = await findExpectedReceiptForUpdate(tx, input.expectedReceiptId);
      if (!receipt || receipt.branchId !== options.branchId) {
        throw notFound('Expected receipt', input.expectedReceiptId);
      }
      assertOwnReceipt(options.partyId, receipt);
      if (receipt.status !== SUBMITTED) {
        refuseWith(
          gatePassErrors.expectedReceiptNotSubmitted,
          EXPECTED_RECEIPT_FIELD,
          `${receipt.id} is ${receipt.status}`,
        );
      }
      const { number } = await allocate(tx, {
        companyId: options.companyId,
        documentType: GATE_PASS_NUMBER,
      });
      const passCode = `${PASS_CODE_PREFIX}${randomUUID()}`;
      const pass: NewGatePass = {
        branchId: options.branchId,
        expectedReceiptId: receipt.id,
        number,
        passCode,
        vehicleRef: input.vehicleRef,
        driverName: input.driverName,
        sealRef: input.sealRef,
        issuedBy: { kind: submitterOf(options.partyId), id: actor.id, name: actor.label },
        stamp,
      };
      const gatePassId = await insertPassOrRefuse(tx, pass);
      return {
        result: { commandId: input.commandId, gatePassId, number, passCode },
        auditedRows: [passAuditRow(gatePassId, pass)],
      };
    },
  };
}
