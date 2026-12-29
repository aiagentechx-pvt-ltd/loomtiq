import { permissionKey } from '@loomtiq/auth';
import { gateStopErrors, type RecordGateInInput } from '@loomtiq/contracts';
import type { AuditedRow, CommandSession } from '@loomtiq/write';
import { gateStopEdit } from '../domain/permissions';
import { decideStopOrRefuse } from './decide-stop';
import type { GateCommandOptions } from './gate-in';
import { GateRefusal } from './refusal';

/**
 * Lets in the held vehicle a gate-in names, in the gate-in's transaction and at its instant. The
 * route's key is the gate-in's, so the right to decide a stop is checked here (ADR-0025 G3).
 */
export async function letInNamedStop(
  { tx, input, actor, stamp }: CommandSession<RecordGateInInput>,
  options: Pick<GateCommandOptions, 'branchId' | 'granted'>,
): Promise<AuditedRow[]> {
  const { gateStopId } = input;
  if (gateStopId === undefined) {
    return [];
  }
  if (!options.granted?.has(permissionKey(gateStopEdit))) {
    throw new GateRefusal(gateStopErrors.gateStopEditRequired, 'gateStopId', gateStopId);
  }
  const { auditRow } = await decideStopOrRefuse(tx, {
    gateStopId,
    branchId: options.branchId,
    status: 'let_in',
    reasonCode: null,
    note: input.letInNote ?? null,
    decidedBy: { id: actor.id, name: actor.label },
    stamp,
  });
  return [auditRow];
}
