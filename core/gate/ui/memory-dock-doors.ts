import {
  assignDockDoorSchema,
  dockDoorErrors,
  dockDoorsQuerySchema,
  gateCommandErrors,
  saveDockDoorSchema,
  type AssignDockDoorInput,
  type AssignDockDoorResult,
  type DockDoor,
  type DockDoorResult,
  type DockDoors,
  type DockDoorsQuery,
  type GateVisit,
  type SaveDockDoorInput,
  type VisitDockDoor,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { AssignDoorWriteResult, DockDoorWriteResult } from './gate-api';
import {
  CommandAnswers,
  invalidCommand,
  isRefusal,
  versionConflict,
  type Refusal,
} from './memory-command-answers';

type StoredDoor = Omit<DockDoor, 'vehicleOnDoor'>;

export interface MemoryDockDoorsOptions {
  doors: readonly StoredDoor[];
  /** The visits of the in-memory gate. A visit on site keeps its door taken. */
  visits: ReadonlyMap<string, GateVisit>;
  putOnDoor: (gateVisitId: string, dockDoor: VisitDockDoor) => void;
  /** A door with a booked slot stays in use. */
  hasBookedSlot: (dockDoorId: string) => boolean;
  now: () => Date;
}

function doorId(seq: number): string {
  return `0199b2a0-7c31-7abc-8def-32${String(seq).padStart(10, '0')}`;
}

/** The dock doors of the in-memory gate, under the server's rules. */
export class MemoryDockDoors {
  private readonly doors: Map<string, StoredDoor>;
  private readonly saves = new CommandAnswers<DockDoorResult>();
  private readonly assigns = new CommandAnswers<AssignDockDoorResult>();

  constructor(private readonly options: MemoryDockDoorsOptions) {
    this.doors = new Map(options.doors.map((door) => [door.id, { ...door }]));
  }

  /** In code order, each with the vehicle on it now. */
  list(query: DockDoorsQuery = {}): DockDoors {
    const { status } = dockDoorsQuerySchema.parse(query);
    const rows = [...this.doors.values()]
      .filter((door) => status === undefined || door.status === status)
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((door) => ({ ...door, vehicleOnDoor: this.vehicleOn(door.id) }));
    return { rows, total: rows.length };
  }

  save(command: SaveDockDoorInput): DockDoorWriteResult {
    const parsed = saveDockDoorSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    const outcome = this.saves.once('save', parsed.data, () => this.saveDoor(parsed.data));
    return isRefusal(outcome) ? outcome : { ok: true, door: outcome };
  }

  assign(command: AssignDockDoorInput): AssignDoorWriteResult {
    const parsed = assignDockDoorSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    const outcome = this.assigns.once('assign', parsed.data, () => this.assignDoor(parsed.data));
    return isRefusal(outcome) ? outcome : { ok: true, assigned: outcome };
  }

  /** Why this door is not an active one. */
  notActiveRefusal(dockDoorId: string): Refusal | undefined {
    const door = this.doors.get(dockDoorId);
    if (!door) {
      return writeRefusal(dockDoorErrors.dockDoorNotFound, 'dockDoorId');
    }
    return door.status === 'inactive'
      ? writeRefusal(dockDoorErrors.dockDoorInactive, 'dockDoorId')
      : undefined;
  }

  /** Why a vehicle may not be given this door. */
  doorRefusal(dockDoorId: string): Refusal | undefined {
    const notActive = this.notActiveRefusal(dockDoorId);
    if (notActive) {
      return notActive;
    }
    return this.vehicleOn(dockDoorId)
      ? writeRefusal(dockDoorErrors.dockDoorOccupied, 'dockDoorId')
      : undefined;
  }

  /** The door as it is named now. */
  names(dockDoorId: string): Pick<StoredDoor, 'id' | 'code' | 'name'> {
    const door = this.doors.get(dockDoorId);
    if (!door) {
      throw new Error(`The dock door ${dockDoorId} was not checked before it was used.`);
    }
    return { id: door.id, code: door.code, name: door.name };
  }

  /** The door as a visit names it, from the instant the vehicle was given it. */
  doorOfVisit(dockDoorId: string, assignedAt: string): VisitDockDoor {
    return { ...this.names(dockDoorId), assignedAt };
  }

  private vehicleOn(dockDoorId: string): DockDoor['vehicleOnDoor'] {
    for (const visit of this.options.visits.values()) {
      if (visit.gateOutAt === null && visit.dockDoor?.id === dockDoorId) {
        return { gateVisitId: visit.id, vehicleRef: visit.vehicleRef };
      }
    }
    return null;
  }

  private saveDoor(input: SaveDockDoorInput): DockDoorResult | Refusal {
    const { commandId, dockDoorId, expectedVersion, code, name, status } = input;
    const current = dockDoorId === undefined ? undefined : this.doors.get(dockDoorId);
    const refusal = this.saveRefusal(input, current);
    if (refusal) {
      return refusal;
    }
    const id = current?.id ?? doorId(this.doors.size + 1);
    const version = (expectedVersion ?? 0) + 1;
    this.doors.set(id, { id, code, name, status, version });
    this.renameOnVisits(id, { code, name });
    return { commandId, dockDoorId: id, status, version };
  }

  /** A visit names its door as the door is named now, also after the vehicle has left. */
  private renameOnVisits(dockDoorId: string, names: Pick<StoredDoor, 'code' | 'name'>) {
    for (const visit of this.options.visits.values()) {
      if (visit.dockDoor?.id === dockDoorId) {
        this.options.putOnDoor(visit.id, { ...visit.dockDoor, ...names });
      }
    }
  }

  private saveRefusal(
    input: SaveDockDoorInput,
    current: StoredDoor | undefined,
  ): Refusal | undefined {
    const { dockDoorId, expectedVersion, code, status } = input;
    if (dockDoorId !== undefined && !current) {
      return writeRefusal(dockDoorErrors.dockDoorNotFound, 'dockDoorId');
    }
    if (current && current.version !== expectedVersion) {
      return versionConflict();
    }
    const isCodeTaken = [...this.doors.values()].some(
      (door) => door.id !== dockDoorId && door.code.toLowerCase() === code.toLowerCase(),
    );
    if (isCodeTaken) {
      return writeRefusal(dockDoorErrors.dockDoorCodeTaken, 'code');
    }
    const isInUse =
      current !== undefined &&
      (this.vehicleOn(current.id) !== null || this.options.hasBookedSlot(current.id));
    return status === 'inactive' && isInUse
      ? writeRefusal(dockDoorErrors.dockDoorInUse, 'status')
      : undefined;
  }

  private assignDoor(input: AssignDockDoorInput): AssignDockDoorResult | Refusal {
    const { commandId, gateVisitId, dockDoorId } = input;
    const refusal = this.visitRefusal(input) ?? this.doorRefusal(dockDoorId);
    if (refusal) {
      return refusal;
    }
    const dockDoor = this.doorOfVisit(dockDoorId, this.options.now().toISOString());
    this.options.putOnDoor(gateVisitId, dockDoor);
    return { commandId, gateVisitId, dockDoor };
  }

  private visitRefusal(input: AssignDockDoorInput): Refusal | undefined {
    const visit = this.options.visits.get(input.gateVisitId);
    if (!visit) {
      return writeRefusal(gateCommandErrors.gateVisitNotFound, 'gateVisitId');
    }
    if (visit.gateOutAt !== null) {
      return writeRefusal(gateCommandErrors.gateVisitAlreadyOut, 'gateVisitId');
    }
    return visit.dockDoor?.id === input.dockDoorId
      ? writeRefusal(dockDoorErrors.dockDoorUnchanged, 'dockDoorId')
      : undefined;
  }
}
