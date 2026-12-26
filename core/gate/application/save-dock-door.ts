import { permissionKey } from '@loomtiq/auth';
import {
  dockDoorErrors,
  dockDoorResultSchema,
  saveDockDoorSchema,
  type DockDoorResult,
  type SaveDockDoorInput,
} from '@loomtiq/contracts';
import {
  isUniqueViolationOn,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { gateDockDoorSave } from '../domain/permissions';
import {
  insertDockDoor,
  lockDockDoor,
  updateDockDoor,
  type DockDoorRow,
  type DockDoorValues,
} from '../infra/dock-door-repository';
import { DOCK_DOOR_CODE_INDEX } from '../infra/schema';
import { assertDoorNotInUse } from './dock-door-in-use';
import { assertBranchInScope, type GateCommandOptions } from './gate-in';
import { DOCK_DOOR_FIELD, GateRefusal } from './refusal';

interface SavedDoor {
  dockDoorId: string;
  version: number;
  /** What the door held before; null for a new door. */
  before: DockDoorValues | null;
}

/** The code index decides, so two people who save the same code at once cannot both succeed. */
async function refuseTakenCode<T>(code: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (isUniqueViolationOn(error, DOCK_DOOR_CODE_INDEX)) {
      throw new GateRefusal(dockDoorErrors.dockDoorCodeTaken, 'code', code);
    }
    throw error;
  }
}

function changedByAnother(door: DockDoorRow): WriteError {
  const { id, code, name, status, version } = door;
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version,
      changedBy: { type: 'user', displayName: door.updatedBy },
      changedAt: door.updatedAt.toISOString(),
      server: { id, code, name, status, version },
    },
  });
}

async function addDoor(
  { tx, stamp }: CommandSession<SaveDockDoorInput>,
  branchId: string,
  values: DockDoorValues,
): Promise<SavedDoor> {
  const dockDoorId = await insertDockDoor(tx, { branchId, values, stamp });
  return { dockDoorId, version: 1, before: null };
}

/** The lock comes first, so no vehicle is put on the door while it is switched off. */
async function changeDoor(
  { tx, input, stamp }: CommandSession<SaveDockDoorInput>,
  target: { branchId: string; dockDoorId: string },
  values: DockDoorValues,
): Promise<SavedDoor> {
  const { dockDoorId } = target;
  const door = await lockDockDoor(tx, target);
  if (!door) {
    throw new GateRefusal(dockDoorErrors.dockDoorNotFound, DOCK_DOOR_FIELD, dockDoorId);
  }
  if (door.version !== input.expectedVersion) {
    throw changedByAnother(door);
  }
  if (values.status === 'inactive') {
    await assertDoorNotInUse(tx, dockDoorId);
  }
  const version = door.version + 1;
  await updateDockDoor(tx, { dockDoorId, values, stamp: { ...stamp, version } });
  return { dockDoorId, version, before: door };
}

function doorAuditRow(saved: SavedDoor, after: DockDoorValues, branchId: string): AuditedRow {
  const { before } = saved;
  const changeOf = (field: keyof DockDoorValues) =>
    before === null
      ? { field, after: after[field] }
      : { field, before: before[field], after: after[field] };
  return {
    entity: 'gate_dock_door',
    entityId: saved.dockDoorId,
    action: before === null ? 'insert' : 'update',
    branchId,
    fields: [changeOf('code'), changeOf('name'), changeOf('status')],
  };
}

/** Adds a door to the active branch, or renames, switches off or switches on one of its doors. */
export function saveDockDoorCommand(
  options: Pick<GateCommandOptions, 'branchId'>,
): CommandDefinition<SaveDockDoorInput, DockDoorResult> {
  const { branchId } = options;
  return {
    module: 'gate',
    name: 'save_dock_door',
    permission: { kind: 'catalogue', key: permissionKey(gateDockDoorSave) },
    schema: saveDockDoorSchema,
    commandId: (input) => input.commandId,
    resultSchema: dockDoorResultSchema,
    handle: async (session) => {
      const { commandId, dockDoorId, code, name, status } = session.input;
      assertBranchInScope(session.scope, branchId);
      const values = { code, name, status };
      const saved = await refuseTakenCode(code, () =>
        dockDoorId === undefined
          ? addDoor(session, branchId, values)
          : changeDoor(session, { branchId, dockDoorId }, values),
      );
      return {
        result: { commandId, dockDoorId: saved.dockDoorId, status, version: saved.version },
        auditedRows: [doorAuditRow(saved, values, branchId)],
      };
    },
  };
}
