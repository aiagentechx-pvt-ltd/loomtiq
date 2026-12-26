import { z } from 'zod';
import { shortText } from './gate-visit';
import { pageSize } from './inventory-read';
import { version } from './purchasing-read';
import { count, id } from './purchasing-refs';

export const dockDoorLimits = { codeLength: 20, nameLength: 60 } as const;
export const dockDoorReadPaths = { doors: '/v1/gate/dock-doors' } as const;

/** A door is switched off, never deleted (rule 7). */
export const dockDoorStatuses = ['active', 'inactive'] as const;

export const dockDoorCode = shortText(dockDoorLimits.codeLength);
export const dockDoorName = shortText(dockDoorLimits.nameLength);
export const dockDoorStatus = z.enum(dockDoorStatuses);

/** A dock door of the active branch, and the vehicle on it now. */
export const dockDoorSchema = z.object({
  id,
  code: dockDoorCode,
  name: dockDoorName,
  status: dockDoorStatus,
  version,
  vehicleOnDoor: z.object({ gateVisitId: id, vehicleRef: z.string() }).nullable(),
});

export const dockDoorsQuerySchema = z.object({ pageSize, status: dockDoorStatus.optional() });

export const dockDoorsSchema = z.object({ rows: z.array(dockDoorSchema), total: count });

export type DockDoorStatus = (typeof dockDoorStatuses)[number];
export type DockDoor = z.infer<typeof dockDoorSchema>;
export type DockDoorsQuery = z.input<typeof dockDoorsQuerySchema>;
export type DockDoors = z.infer<typeof dockDoorsSchema>;
