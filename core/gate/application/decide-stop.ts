import { gateStopErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow } from '@loomtiq/write';
import { decideStop, findStopById, type StopDecision } from '../infra/gate-stop-repository';
import { GateRefusal } from './refusal';

/** Says why no stop could be decided: it is not in this branch, or it was decided already. */
async function refusalForStopNotHeld(
  tx: AppDatabase,
  { branchId, gateStopId }: StopDecision,
): Promise<GateRefusal> {
  const stop = await findStopById(tx, gateStopId);
  const refusal =
    stop?.branchId === branchId ? gateStopErrors.gateStopNotHeld : gateStopErrors.gateStopNotFound;
  return new GateRefusal(refusal, 'gateStopId', gateStopId);
}

/** Decides a held stop, or refuses. Gives the instants of the stop and the audit row of the decision. */
export async function decideStopOrRefuse(
  tx: AppDatabase,
  decision: StopDecision,
): Promise<{ stoppedAt: Date; decidedAt: Date; auditRow: AuditedRow }> {
  const decided = await decideStop(tx, decision);
  if (!decided?.decidedAt) {
    throw await refusalForStopNotHeld(tx, decision);
  }
  const given = [
    { field: 'decision_reason_code', before: null, after: decision.reasonCode },
    { field: 'decision_note', before: null, after: decision.note },
  ].filter((field) => field.after !== null);
  return {
    stoppedAt: decided.stoppedAt,
    decidedAt: decided.decidedAt,
    auditRow: {
      entity: 'gate_stop',
      entityId: decision.gateStopId,
      action: 'update',
      branchId: decision.branchId,
      fields: [
        { field: 'status', before: 'held', after: decision.status },
        { field: 'decided_at', before: null, after: decided.decidedAt.toISOString() },
        ...given,
      ],
    },
  };
}
