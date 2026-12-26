import { permissionKey } from '@loomtiq/auth';
import {
  assignDockDoorResultSchema,
  assignDockDoorSchema,
  dockDoorErrors,
  gateCommandErrors,
  type AssignDockDoorInput,
  type AssignDockDoorResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { gateVisitEdit } from '../domain/permissions';
import { lockVisit } from '../infra/gate-visit-repository';
import { clearDoorOfVisits, findDoorsOfVisits } from '../infra/visit-door-repository';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { DOCK_DOOR_FIELD, GATE_VISIT_FIELD, GateRefusal } from './refusal';
import { lockActiveDoor, putVehicleOnDoor } from './vehicle-door';

/** Holds the visit, so the vehicle cannot leave while it is being given a door. */
async function lockVisitOnSite(
  tx: AppDatabase,
  target: { branchId: string; gateVisitId: string },
): Promise<void> {
  const visit = await lockVisit(tx, target);
  if (!visit) {
    throw new GateRefusal(
      gateCommandErrors.gateVisitNotFound,
      GATE_VISIT_FIELD,
      target.gateVisitId,
    );
  }
  if (visit.gateOutAt !== null) {
    throw new GateRefusal(
      gateCommandErrors.gateVisitAlreadyOut,
      GATE_VISIT_FIELD,
      target.gateVisitId,
    );
  }
}

/**
 * Gives a vehicle on site a free door, or moves it to another. Every command takes the door's lock
 * before the visit's, so two of them never wait for each other. The visit row is not written.
 */
export function assignDockDoorCommand(
  options: Pick<GateCommandOptions, 'branchId'>,
): CommandDefinition<AssignDockDoorInput, AssignDockDoorResult> {
  const { branchId } = options;
  return {
    module: 'gate',
    name: 'assign_dock_door',
    permission: { kind: 'catalogue', key: permissionKey(gateVisitEdit) },
    schema: assignDockDoorSchema,
    commandId: (input) => input.commandId,
    resultSchema: assignDockDoorResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      const { commandId, gateVisitId, dockDoorId } = input;
      assertBranchInScope(scope, branchId);
      const door = await lockActiveDoor(tx, { branchId, dockDoorId });
      await lockVisitOnSite(tx, { branchId, gateVisitId });
      const doorsOfVisit = await findDoorsOfVisits(tx, [gateVisitId]);
      const oldDoor = doorsOfVisit.find((given) => given.onDoor);
      if (oldDoor?.dockDoorId === door.id) {
        throw new GateRefusal(dockDoorErrors.dockDoorUnchanged, DOCK_DOOR_FIELD, door.code);
      }
      if (oldDoor) {
        await clearDoorOfVisits(tx, { gateVisitIds: [gateVisitId], stamp });
      }
      await putVehicleOnDoor(tx, door, {
        branchId,
        gateVisitId,
        dockDoorId,
        assignedBy: { id: actor.id, name: actor.label },
        stamp,
      });
      const { id, code, name } = door;
      return {
        result: {
          commandId,
          gateVisitId,
          dockDoor: { id, code, name, assignedAt: stamp.at.toISOString() },
        },
        auditedRows: [
          {
            entity: 'gate_visit',
            entityId: gateVisitId,
            action: 'update',
            branchId,
            fields: [{ field: 'dock_door', before: oldDoor?.code ?? null, after: code }],
          },
        ],
      };
    },
  };
}
