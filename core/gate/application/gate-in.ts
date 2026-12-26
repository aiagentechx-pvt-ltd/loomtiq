import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  expectedReceiptStatuses,
  gateCommandErrors,
  gateStopErrors,
  gateVisitResultSchema,
  recordGateInSchema,
  type GateVisitResult,
  type RecordGateInInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { attachToRecord } from '@loomtiq/files';
import type { ResolvedScope } from '@loomtiq/tenancy';
import {
  isUniqueViolationOn,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { gateVisitSave } from '../domain/permissions';
import { insertGateVisit, type NewGateVisit } from '../infra/gate-visit-repository';
import { EXPECTED_RECEIPT_ON_SITE_INDEX, VISIT_OF_STOP_INDEX } from '../infra/schema';
import { detailAuditFields } from './gate-in-details';
import { letInNamedStop } from './let-in-stop';
import type { GatePorts } from './ports';
import { assertNoReceiptHeld } from './held-receipts';
import { EXPECTED_RECEIPT_FIELD, GateRefusal } from './refusal';
import { gateOutVoidedVisits } from './voided-visits';

/** What a command factory closes over: the request's branch, never a body field. */
export interface GateCommandOptions {
  readonly branchId: string;
  readonly ports: GatePorts;
  /** The principal's keys, for a rule that needs a second key inside the command. */
  readonly granted?: ReadonlySet<string>;
}

const SUBMITTED = 'submitted' satisfies (typeof expectedReceiptStatuses)[number];

/** The command's branch is the principal's active branch; it must be one the principal may use. */
export function assertBranchInScope(scope: ResolvedScope, branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Branch ${branchId} is not in your scope.`,
    );
  }
}

/** Refuses the first expected receipt that is unknown here, not submitted, or in another branch. */
export async function assertReceiptsCanArrive(
  options: GateCommandOptions,
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<void> {
  const found = await options.ports.lookupExpectedReceipts(tx, expectedReceiptIds);
  for (const id of expectedReceiptIds) {
    const receipt = found.get(id);
    if (!receipt || receipt.branchId !== options.branchId) {
      throw new GateRefusal(gateCommandErrors.expectedReceiptNotFound, EXPECTED_RECEIPT_FIELD, id);
    }
    if (receipt.status !== SUBMITTED) {
      throw new GateRefusal(
        gateCommandErrors.expectedReceiptNotSubmitted,
        EXPECTED_RECEIPT_FIELD,
        id,
      );
    }
  }
}

/**
 * Two guards can race, so the database decides: the partial unique index on expected receipts that
 * are on site refuses the second one, and no read-then-write check is made.
 */
async function insertVisitOrRefuse(tx: AppDatabase, visit: NewGateVisit): Promise<string> {
  try {
    return await insertGateVisit(tx, visit);
  } catch (error) {
    if (isUniqueViolationOn(error, EXPECTED_RECEIPT_ON_SITE_INDEX)) {
      throw new GateRefusal(
        gateCommandErrors.expectedReceiptOnSite,
        EXPECTED_RECEIPT_FIELD,
        visit.expectedReceiptIds.join(', '),
      );
    }
    if (visit.gateStopId !== null && isUniqueViolationOn(error, VISIT_OF_STOP_INDEX)) {
      throw new GateRefusal(gateStopErrors.gateStopNotHeld, 'gateStopId', visit.gateStopId);
    }
    throw error;
  }
}

function gateInAuditRow(
  gateVisitId: string,
  { input, stamp }: CommandSession<RecordGateInInput>,
  branchId: string,
): AuditedRow {
  return {
    entity: 'gate_visit',
    entityId: gateVisitId,
    action: 'insert',
    branchId,
    fields: [
      { field: 'vehicle_ref', after: input.vehicleRef },
      { field: 'driver_name', after: input.driverName },
      { field: 'gate_in_at', after: stamp.at.toISOString() },
      { field: 'expected_receipt_ids', after: input.expectedReceiptIds },
      ...(input.gateStopId === undefined
        ? []
        : [{ field: 'gate_stop_id', after: input.gateStopId }]),
      ...detailAuditFields(input.details),
    ],
  };
}

export function recordGateInCommand(
  options: GateCommandOptions,
): CommandDefinition<RecordGateInInput, GateVisitResult> {
  return {
    module: 'gate',
    name: 'record_gate_in',
    permission: { kind: 'catalogue', key: permissionKey(gateVisitSave) },
    schema: recordGateInSchema,
    commandId: (input) => input.commandId,
    resultSchema: gateVisitResultSchema,
    handle: async (session) => {
      const { tx, input, scope, stamp, actor, auth } = session;
      assertBranchInScope(scope, options.branchId);
      await assertReceiptsCanArrive(options, tx, input.expectedReceiptIds);
      const letInAuditRows = await letInNamedStop(session, options);
      // The receipts of the vehicle just let in are free by now.
      await assertNoReceiptHeld(tx, input.expectedReceiptIds);
      const voidedVisitAuditRows = await gateOutVoidedVisits(tx, {
        branchId: options.branchId,
        vehicleRef: input.vehicleRef,
        stamp,
        lookupExpectedReceipts: options.ports.lookupExpectedReceipts,
      });
      const gateVisitId = await insertVisitOrRefuse(tx, {
        branchId: options.branchId,
        vehicleRef: input.vehicleRef,
        driverName: input.driverName,
        details: input.details,
        expectedReceiptIds: input.expectedReceiptIds,
        gateStopId: input.gateStopId ?? null,
        recordedBy: { id: actor.id, name: actor.label },
        stamp,
      });
      await attachToRecord(tx, {
        auth,
        attachmentIds: input.details.photoFileIds,
        record: { module: 'gate', entity: 'gate_visit', id: gateVisitId },
      });
      return {
        result: {
          commandId: input.commandId,
          gateVisitId,
          gateInAt: stamp.at.toISOString(),
          gateOutAt: null,
        },
        auditedRows: [
          ...letInAuditRows,
          ...voidedVisitAuditRows,
          gateInAuditRow(gateVisitId, session, options.branchId),
        ],
      };
    },
  };
}
