import { z } from 'zod';
import {
  gateStopNote,
  gateStopReasonCode,
  gateStopStatuses,
  stoppedReceiptIds,
  stopPhotoIds,
} from './gate-stop';
import { driverName, vehicleRef } from './gate-visit';
import { commandEnvelope, commandId } from './inventory-commands';
import { id } from './purchasing-refs';

/** The server stamps every instant of a stop, so no command carries one (ADR-0025 G1). */
const stoppedVehicle = {
  ...commandEnvelope,
  vehicleRef,
  driverName,
  expectedReceiptIds: stoppedReceiptIds,
  reasonCode: gateStopReasonCode,
  /** Required for the reasons the pack marks so. */
  note: gateStopNote.optional(),
  photoFileIds: stopPhotoIds.default([]),
};

export const holdVehicleSchema = z.object(stoppedVehicle);

/** A vehicle turned away the moment it arrives: a stop that is created decided. */
export const turnVehicleAwaySchema = z.object(stoppedVehicle);

export const turnHeldVehicleAwaySchema = z.object({
  ...commandEnvelope,
  gateStopId: id,
  /** Why it is turned away. The stop keeps the reason it was held for. */
  reasonCode: gateStopReasonCode,
  note: gateStopNote.optional(),
});

export const gateStopResultSchema = z.object({
  commandId,
  gateStopId: id,
  status: z.enum(gateStopStatuses),
  stoppedAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
});

/** The codes the stop commands, and a gate-in that names a stop, add to the write envelope. */
export const gateStopErrors = {
  expectedReceiptHeld: {
    code: 'expected_receipt_held',
    message: 'The expected receipt is on a vehicle that is held at the gate.',
  },
  gateStopNotFound: {
    code: 'gate_stop_not_found',
    message: 'The held vehicle was not found in this branch.',
  },
  gateStopNotHeld: {
    code: 'gate_stop_not_held',
    message: 'The vehicle is no longer held: somebody let it in or turned it away.',
  },
  stopReasonUnknown: {
    code: 'stop_reason_unknown',
    message: 'This reason is not in the list of stop reasons.',
  },
  stopNoteRequired: {
    code: 'stop_note_required',
    message: 'This reason needs a note.',
  },
  gateStopEditRequired: {
    code: 'gate_stop_edit_required',
    message: 'You do not have the right to let a held vehicle in.',
  },
} as const;

export type HoldVehicleInput = z.infer<typeof holdVehicleSchema>;
export type TurnVehicleAwayInput = z.infer<typeof turnVehicleAwaySchema>;
export type TurnHeldVehicleAwayInput = z.infer<typeof turnHeldVehicleAwaySchema>;
export type GateStopResult = z.infer<typeof gateStopResultSchema>;
