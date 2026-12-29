import { gateStopErrors } from '@loomtiq/contracts';
import type { GatePorts } from './ports';
import { GateRefusal } from './refusal';

/** Refuses a reason the edition's pack does not list, and one that needs a note and has none. */
export function assertKnownReason(
  ports: Pick<GatePorts, 'stopReasons'>,
  given: { reasonCode: string; note?: string | undefined },
): void {
  const reason = ports.stopReasons?.().find(({ code }) => code === given.reasonCode);
  if (!reason) {
    throw new GateRefusal(gateStopErrors.stopReasonUnknown, 'reasonCode', given.reasonCode);
  }
  if (reason.noteRequired && given.note === undefined) {
    throw new GateRefusal(gateStopErrors.stopNoteRequired, 'note', given.reasonCode);
  }
}
