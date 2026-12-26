import {
  gateCommandErrors,
  gateStopErrors,
  type GateStopResult,
  type HoldVehicleInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { attachToRecord } from '@loomtiq/files';
import { isUniqueViolationOn, type AuditedRow, type CommandSession } from '@loomtiq/write';
import { insertGateStop, type NewGateStop } from '../infra/gate-stop-repository';
import { findOnSiteReceiptIds } from '../infra/gate-visit-repository';
import { OPEN_STOP_FOR_RECEIPT_INDEX } from '../infra/schema';
import {
  assertBranchInScope,
  assertReceiptsCanArrive,
  EXPECTED_RECEIPT_FIELD,
  type GateCommandOptions,
} from './gate-in';
import { GateRefusal } from './refusal';
import { assertKnownReason } from './stop-reasons';

/** A stop takes the receipts a gate-in would take, and none that is already inside the gate. */
async function assertReceiptsCanStop(
  options: GateCommandOptions,
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<void> {
  if (expectedReceiptIds.length === 0) {
    return;
  }
  await assertReceiptsCanArrive(options, tx, expectedReceiptIds);
  const [onSiteId] = await findOnSiteReceiptIds(tx, expectedReceiptIds);
  if (onSiteId !== undefined) {
    throw new GateRefusal(
      gateCommandErrors.expectedReceiptOnSite,
      EXPECTED_RECEIPT_FIELD,
      onSiteId,
    );
  }
}

/** Two guards can race, so the open-stop index decides which stop an expected receipt is on. */
async function insertStopOrRefuse(tx: AppDatabase, stop: NewGateStop): Promise<string> {
  try {
    return await insertGateStop(tx, stop);
  } catch (error) {
    if (isUniqueViolationOn(error, OPEN_STOP_FOR_RECEIPT_INDEX)) {
      throw new GateRefusal(
        gateStopErrors.expectedReceiptHeld,
        EXPECTED_RECEIPT_FIELD,
        stop.expectedReceiptIds.join(', '),
      );
    }
    throw error;
  }
}

/** The audit row of a new stop. A note, receipts or photos that were not given are not listed. */
function stopAuditRow(gateStopId: string, stop: NewGateStop): AuditedRow {
  const fields: AuditedRow['fields'] = [
    { field: 'vehicle_ref', after: stop.vehicleRef },
    { field: 'driver_name', after: stop.driverName },
    { field: 'status', after: stop.status },
    { field: 'stopped_at', after: stop.stamp.at.toISOString() },
    { field: 'reason_code', after: stop.reasonCode },
  ];
  return {
    entity: 'gate_stop',
    entityId: gateStopId,
    action: 'insert',
    branchId: stop.branchId,
    fields: [
      ...fields,
      ...(stop.note === null ? [] : [{ field: 'note', after: stop.note }]),
      ...(stop.expectedReceiptIds.length === 0
        ? []
        : [{ field: 'expected_receipt_ids', after: [...stop.expectedReceiptIds] }]),
      ...(stop.photoFileIds.length === 0
        ? []
        : [{ field: 'photo_file_ids', after: [...stop.photoFileIds] }]),
    ],
  };
}

/** Checks and writes a vehicle stopped at the gate, with its receipts and photos. */
export async function recordStop(
  { tx, input, scope, stamp, actor, auth }: CommandSession<HoldVehicleInput>,
  options: GateCommandOptions,
): Promise<{ result: GateStopResult; auditedRows: AuditedRow[] }> {
  assertBranchInScope(scope, options.branchId);
  assertKnownReason(options.ports, input);
  await assertReceiptsCanStop(options, tx, input.expectedReceiptIds);
  const stop: NewGateStop = {
    branchId: options.branchId,
    vehicleRef: input.vehicleRef,
    driverName: input.driverName,
    status: 'held',
    reasonCode: input.reasonCode,
    note: input.note ?? null,
    expectedReceiptIds: input.expectedReceiptIds,
    photoFileIds: input.photoFileIds,
    stoppedBy: { id: actor.id, name: actor.label },
    stamp,
  };
  const gateStopId = await insertStopOrRefuse(tx, stop);
  await attachToRecord(tx, {
    auth,
    attachmentIds: input.photoFileIds,
    record: { module: 'gate', entity: 'gate_stop', id: gateStopId },
  });
  return {
    result: {
      commandId: input.commandId,
      gateStopId,
      status: stop.status,
      stoppedAt: stamp.at.toISOString(),
      decidedAt: null,
    },
    auditedRows: [stopAuditRow(gateStopId, stop)],
  };
}
