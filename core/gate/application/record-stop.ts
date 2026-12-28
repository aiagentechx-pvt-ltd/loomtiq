import {
  gateStopErrors,
  type GateStopResult,
  type HoldVehicleInput,
  type TurnVehicleAwayInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { attachToRecord } from '@loomtiq/files';
import { isUniqueViolationOn, type AuditedRow, type CommandSession } from '@loomtiq/write';
import { insertGateStop, type NewGateStop } from '../infra/gate-stop-repository';
import { OPEN_STOP_FOR_RECEIPT_INDEX } from '../infra/schema';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { assertNoReceiptHeld } from './held-receipts';
import { assertReceiptsOutsideGate } from './receipts-outside-gate';
import { EXPECTED_RECEIPT_FIELD, GateRefusal } from './refusal';
import { assertKnownReason } from './stop-reasons';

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
  const fields: { field: string; after: string }[] = [
    { field: 'vehicle_ref', after: stop.vehicleRef },
    { field: 'driver_name', after: stop.driverName },
    { field: 'status', after: stop.status },
    { field: 'stopped_at', after: stop.stamp.at.toISOString() },
    { field: 'reason_code', after: stop.reasonCode },
  ];
  if (stop.status === 'turned_away') {
    fields.push({ field: 'decided_at', after: stop.stamp.at.toISOString() });
  }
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

/**
 * Checks and writes a vehicle stopped at the gate, with its receipts and photos: held, or turned
 * away at once. Both make the same checks (ADR-0025 G3).
 */
export async function recordStop(
  { tx, input, scope, stamp, actor, auth }: CommandSession<HoldVehicleInput | TurnVehicleAwayInput>,
  options: GateCommandOptions & Pick<NewGateStop, 'status'>,
): Promise<{ result: GateStopResult; auditedRows: AuditedRow[] }> {
  assertBranchInScope(scope, options.branchId);
  assertKnownReason(options.ports, input);
  if (input.expectedReceiptIds.length > 0) {
    await assertReceiptsOutsideGate(options, tx, input.expectedReceiptIds);
  }
  // The open-stop index does not see a vehicle turned away at once: its links are never open.
  if (options.status === 'turned_away') {
    await assertNoReceiptHeld(tx, input.expectedReceiptIds);
  }
  const stop: NewGateStop = {
    branchId: options.branchId,
    vehicleRef: input.vehicleRef,
    driverName: input.driverName,
    status: options.status,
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
  const stoppedAt = stamp.at.toISOString();
  return {
    result: {
      commandId: input.commandId,
      gateStopId,
      status: stop.status,
      stoppedAt,
      decidedAt: stop.status === 'turned_away' ? stoppedAt : null,
    },
    auditedRows: [stopAuditRow(gateStopId, stop)],
  };
}
