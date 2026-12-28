import { z } from 'zod';
import { dockDoorCode, dockDoorName, dockDoorStatus } from './gate-dock-door';
import { visitDockDoorSchema } from './gate-visit';
import { commandEnvelope, commandId } from './inventory-commands';
import { version } from './purchasing-read';
import { id } from './purchasing-refs';

const dockDoorMessages = {
  versionWithDoor: 'A new door has no version, and a change names the version read.',
} as const;

/** Adds a door, or changes one in place at the version read. */
export const saveDockDoorSchema = z
  .object({
    ...commandEnvelope,
    /** Absent for a new door. */
    dockDoorId: id.optional(),
    /** Null for a new door, the version read for a change. */
    expectedVersion: version.nullable(),
    /** Unique among the branch's doors, compared without regard to case. */
    code: dockDoorCode,
    name: dockDoorName,
    status: dockDoorStatus,
  })
  .refine((door) => (door.dockDoorId === undefined) === (door.expectedVersion === null), {
    message: dockDoorMessages.versionWithDoor,
    path: ['expectedVersion'],
  });

/** Gives a vehicle on site a door, or moves it to another. The server stamps the instant. */
export const assignDockDoorSchema = z.object({
  ...commandEnvelope,
  gateVisitId: id,
  dockDoorId: id,
});

export const dockDoorResultSchema = z.object({
  commandId,
  dockDoorId: id,
  status: dockDoorStatus,
  version,
});

export const assignDockDoorResultSchema = z.object({
  commandId,
  gateVisitId: id,
  dockDoor: visitDockDoorSchema,
});

/** The codes the door commands, and a gate-in that names a door, add to the write envelope. */
export const dockDoorErrors = {
  dockDoorNotFound: {
    code: 'dock_door_not_found',
    message: 'The dock door was not found in this branch.',
  },
  dockDoorCodeTaken: {
    code: 'dock_door_code_taken',
    message: 'This branch already has a dock door with this code.',
  },
  dockDoorInactive: {
    code: 'dock_door_inactive',
    message: 'This dock door is not in use. Choose another one.',
  },
  dockDoorInUse: {
    code: 'dock_door_in_use',
    message: 'A vehicle or a booked slot is on this dock door.',
  },
  dockDoorOccupied: {
    code: 'dock_door_occupied',
    message: 'Another vehicle is on this dock door.',
  },
  dockDoorUnchanged: {
    code: 'dock_door_unchanged',
    message: 'The vehicle is already on this dock door.',
  },
} as const;

export type SaveDockDoorInput = z.infer<typeof saveDockDoorSchema>;
export type AssignDockDoorInput = z.infer<typeof assignDockDoorSchema>;
export type DockDoorResult = z.infer<typeof dockDoorResultSchema>;
export type AssignDockDoorResult = z.infer<typeof assignDockDoorResultSchema>;
