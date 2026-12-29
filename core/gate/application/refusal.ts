import type {
  dockDoorErrors,
  dockSlotErrors,
  gateCommandErrors,
  gateStopErrors,
} from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteFailureBody,
} from '@loomtiq/write';

/** The field a refusal about an expected receipt names. */
export const EXPECTED_RECEIPT_FIELD = 'expectedReceiptIds';

/** The field a refusal about a visit names. */
export const GATE_VISIT_FIELD = 'gateVisitId';

/** The field a refusal about a dock door names. */
export const DOCK_DOOR_FIELD = 'dockDoorId';

/** The field a refusal about a booked slot names. */
export const DOCK_SLOT_FIELD = 'dockSlotId';

type GateRefusalCode =
  | typeof gateCommandErrors.expectedReceiptNotFound
  | typeof gateCommandErrors.expectedReceiptNotSubmitted
  | typeof gateCommandErrors.expectedReceiptOnSite
  | typeof gateCommandErrors.gateVisitNotFound
  | typeof gateCommandErrors.gateVisitAlreadyOut
  | typeof gateStopErrors.expectedReceiptHeld
  | typeof gateStopErrors.gateStopNotFound
  | typeof gateStopErrors.gateStopNotHeld
  | typeof gateStopErrors.stopReasonUnknown
  | typeof gateStopErrors.stopNoteRequired
  | typeof gateStopErrors.gateStopEditRequired
  | typeof dockDoorErrors.dockDoorNotFound
  | typeof dockDoorErrors.dockDoorCodeTaken
  | typeof dockDoorErrors.dockDoorInactive
  | typeof dockDoorErrors.dockDoorInUse
  | typeof dockDoorErrors.dockDoorOccupied
  | typeof dockDoorErrors.dockDoorUnchanged
  | typeof dockSlotErrors.dockSlotNotFound
  | typeof dockSlotErrors.dockSlotNotOpen
  | typeof dockSlotErrors.dockSlotOverlap
  | typeof dockSlotErrors.expectedReceiptHasOpenSlot;

/** The status each refusal travels with. The body carries the gate code, not this one. */
const STATUS_CODE: Record<GateRefusalCode['code'], WriteErrorCode> = {
  expected_receipt_not_found: WriteErrorCode.notFound,
  expected_receipt_not_submitted: WriteErrorCode.invalid,
  expected_receipt_on_site: WriteErrorCode.inUse,
  gate_visit_not_found: WriteErrorCode.notFound,
  gate_visit_already_out: WriteErrorCode.conflict,
  expected_receipt_held: WriteErrorCode.inUse,
  gate_stop_not_found: WriteErrorCode.notFound,
  gate_stop_not_held: WriteErrorCode.conflict,
  stop_reason_unknown: WriteErrorCode.invalid,
  stop_note_required: WriteErrorCode.invalid,
  gate_stop_edit_required: WriteErrorCode.invalid,
  dock_door_not_found: WriteErrorCode.notFound,
  dock_door_code_taken: WriteErrorCode.invalid,
  dock_door_inactive: WriteErrorCode.invalid,
  dock_door_in_use: WriteErrorCode.inUse,
  dock_door_occupied: WriteErrorCode.inUse,
  dock_door_unchanged: WriteErrorCode.invalid,
  dock_slot_not_found: WriteErrorCode.notFound,
  dock_slot_not_open: WriteErrorCode.conflict,
  dock_slot_overlap: WriteErrorCode.inUse,
  expected_receipt_has_open_slot: WriteErrorCode.inUse,
};

/**
 * A coded gate refusal. It is a `WriteError`, so every host filter gives it its status,
 * and its body carries the contract code and message instead of the generic ones.
 */
export class GateRefusal extends WriteError {
  constructor(
    private readonly refusal: GateRefusalCode,
    field: string,
    value: string,
  ) {
    const code = STATUS_CODE[refusal.code];
    super(code, writeErrorMessage(code), {
      fields: [{ field, message: `${refusal.message} (${value})` }],
    });
    this.name = 'GateRefusal';
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusal.code, message: this.refusal.message };
  }
}

/** The usual version conflict: someone saved the row after it was read. `server` is what it holds now. */
export function changedByAnother(
  row: { version: number; updatedBy: string; updatedAt: Date },
  server: Record<string, unknown>,
): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: row.version,
      changedBy: { type: 'user', displayName: row.updatedBy },
      changedAt: row.updatedAt.toISOString(),
      server,
    },
  });
}
