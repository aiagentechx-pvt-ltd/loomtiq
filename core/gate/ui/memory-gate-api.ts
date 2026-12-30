import {
  gateCommandErrors,
  onSiteVisitsQuerySchema,
  recordGateInSchema,
  recordGateOutSchema,
  dockScheduleQuerySchema,
  type AssignDockDoorInput,
  type BookDockSlotInput,
  type CancelDockSlotInput,
  type ChangeDockSlotInput,
  type DockDoors,
  type DockDoorsQuery,
  type DockSchedule,
  type DockScheduleQuery,
  type DockSlot,
  type GateStop,
  type GateStopReason,
  type GateStops,
  type GateStopsQuery,
  type GateVisit,
  type GateVisitResult,
  type HoldVehicleInput,
  type OnSiteVisits,
  type OnSiteVisitsQuery,
  type Quantity,
  type RecordGateInInput,
  type RecordGateOutInput,
  type SaveDockDoorInput,
  type TurnHeldVehicleAwayInput,
  type TurnVehicleAwayInput,
} from '@loomtiq/contracts';
import { fixedDecimal } from '@loomtiq/decimal';
import { writeRefusal } from '@loomtiq/write/envelope';
import type {
  AssignDoorWriteResult,
  DockDoorWriteResult,
  DockSlotWriteResult,
  ExpectedReceiptChoice,
  GateApi,
  GateStopWriteResult,
  GateWriteResult,
} from './gate-api';
import {
  createDockSlotSamples,
  createGateSample,
  createHeldStopSample,
  gateSampleDoors,
  gateSampleIds,
  gateSamplePeople,
  gateSampleStopReasons,
  heldReceiptChoice,
  slotReceiptChoices,
} from './gate-sample';
import { invalidCommand } from './memory-command-answers';
import { MemoryDockDoors } from './memory-dock-doors';
import { MemoryDockSlots } from './memory-dock-slots';
import { memoryPassRegister } from './memory-pass-register';
import { MemoryGateStops } from './memory-gate-stops';

type StoredIn = { payloadKey: string; result: GateVisitResult };
type StoredOut = { payloadKey: string; result: GateVisitResult };

interface GateState {
  visits: Map<string, GateVisit>;
  gateIns: Map<string, StoredIn>;
  gateOuts: Map<string, StoredOut>;
  seq: number;
  choices: Map<string, ExpectedReceiptChoice>;
}

function nextVisitId(seq: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(30).padStart(2, '0')}${String(seq).padStart(10, '0')}`;
}

const WEIGHT_PRECISION = 20;
const WEIGHT_SCALE = 6;

/** A weight the way the server stores it: numeric(20, 6), so "14820" reads back as "14820.000000". */
function storedWeight(weight: Quantity | null): Quantity | null {
  if (weight === null) return null;
  return {
    value: fixedDecimal(weight.value, WEIGHT_PRECISION, WEIGHT_SCALE, 'Gate weight'),
    unit: weight.unit,
  };
}

function storedDetails(details: RecordGateInInput['details']): RecordGateInInput['details'] {
  return {
    ...details,
    grossWeight: storedWeight(details.grossWeight),
    invoiceGrossWeight: storedWeight(details.invoiceGrossWeight),
  };
}

function payloadKeyOf(command: RecordGateInInput): string {
  return JSON.stringify({
    vehicleRef: command.vehicleRef,
    driverName: command.driverName,
    expectedReceiptIds: command.expectedReceiptIds,
    details: command.details,
    gateStopId: command.gateStopId,
    letInNote: command.letInNote,
    dockDoorId: command.dockDoorId,
  });
}

export interface MemoryGateApiOptions {
  /** Seed with the sample on-site visit. */
  withSampleVisit?: boolean;
  /** Seed with the sample held vehicle. */
  withSampleStop?: boolean;
  /** Seed with the three sample dock doors. */
  withSampleDoors?: boolean;
  /** Seed with the sample dock schedule: a vehicle on door 1, a slot on door 2, a late one on door 3. */
  withSampleSchedule?: boolean;
  choices?: readonly ExpectedReceiptChoice[];
  /** The clock that stamps every instant. The system clock when left out. */
  now?: () => Date;
}

/** In-memory gate API for the screen: idempotent gate-in, gate-out, stops, doors and slots. */
export class MemoryGateApi implements GateApi {
  private readonly state: GateState;
  private readonly gateStops: MemoryGateStops;
  private readonly gateDoors: MemoryDockDoors;
  private readonly gateSlots: MemoryDockSlots;
  private readonly now: () => Date;
  readonly passRegister = memoryPassRegister();

  constructor(options: MemoryGateApiOptions = {}) {
    const sample = createGateSample();
    const { withSampleSchedule = false } = options;
    const choices = new Map(
      (options.choices ?? [sample.choice, heldReceiptChoice, ...slotReceiptChoices]).map(
        (choice) => [choice.expectedReceiptId, choice],
      ),
    );
    const visits = new Map<string, GateVisit>();
    if (options.withSampleVisit) {
      visits.set(sample.visit.id, structuredClone(sample.visit));
    }
    this.state = {
      visits,
      gateIns: new Map(),
      gateOuts: new Map(),
      seq: 1,
      choices,
    };
    this.now = options.now ?? (() => new Date());
    this.gateStops = new MemoryGateStops({
      stops: options.withSampleStop ? [createHeldStopSample()] : [],
      reasons: gateSampleStopReasons,
      receiptNumber: (id) => choices.get(id)?.expectedReceiptNumber,
      isOnSite: (id) => this.isOnSite(id),
      now: this.now,
    });
    this.gateDoors = new MemoryDockDoors({
      doors: options.withSampleDoors || withSampleSchedule ? gateSampleDoors : [],
      visits,
      putOnDoor: (gateVisitId, dockDoor) => {
        const visit = visits.get(gateVisitId);
        if (visit) visits.set(gateVisitId, { ...visit, dockDoor });
      },
      hasBookedSlot: (dockDoorId) => this.gateSlots.hasBookedSlot(dockDoorId),
      now: this.now,
    });
    this.gateSlots = new MemoryDockSlots({
      slots: withSampleSchedule ? createDockSlotSamples() : [],
      doorRefusal: (dockDoorId) => this.gateDoors.notActiveRefusal(dockDoorId),
      doorNames: (dockDoorId) => this.gateDoors.names(dockDoorId),
      receiptNumber: (id) => choices.get(id)?.expectedReceiptNumber,
      isOnSite: (id) => this.isOnSite(id),
      now: this.now,
    });
    if (withSampleSchedule) {
      const dockDoor = this.gateDoors.doorOfVisit(gateSampleIds.dockDoor, sample.visit.gateInAt);
      visits.set(sample.visit.id, { ...structuredClone(sample.visit), dockDoor });
    }
  }

  /** Newest gate-in first; the page token is the id of the last visit already read. */
  onSite(query: OnSiteVisitsQuery = {}): Promise<OnSiteVisits> {
    const { pageSize, pageToken } = onSiteVisitsQuerySchema.parse(query);
    const onSite = [...this.state.visits.values()]
      .filter((visit) => visit.gateOutAt === null)
      .sort((a, b) => b.gateInAt.localeCompare(a.gateInAt) || b.id.localeCompare(a.id));
    const tokenAt = onSite.findIndex((visit) => visit.id === pageToken);
    if (pageToken !== undefined && tokenAt === -1) {
      return Promise.resolve({ rows: [], nextPageToken: null, total: onSite.length });
    }
    const start = pageToken === undefined ? 0 : tokenAt + 1;
    const page = onSite.slice(start, start + pageSize);
    const last = page[page.length - 1];
    const hasMore = start + pageSize < onSite.length;
    return Promise.resolve({
      rows: page.map((visit) => structuredClone(visit)),
      nextPageToken: hasMore && last ? last.id : null,
      total: onSite.length,
    });
  }

  visit(gateVisitId: string): Promise<GateVisit | null> {
    const row = this.state.visits.get(gateVisitId);
    return Promise.resolve(row ? structuredClone(row) : null);
  }

  async recordGateIn(command: RecordGateInInput): Promise<GateWriteResult> {
    const parsed = recordGateInSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    const input = parsed.data;
    const replay = this.state.gateIns.get(input.commandId);
    const key = payloadKeyOf(input);
    if (replay) {
      return replay.payloadKey === key
        ? { ok: true, visit: structuredClone(replay.result) }
        : writeRefusal({
            code: 'idempotency_conflict',
            message: 'This command id was used with another payload.',
          });
    }
    const refusal = this.arrivalRefusal(input);
    if (refusal) {
      return refusal;
    }
    const gateInAt = this.now().toISOString();
    const gateVisitId = nextVisitId(this.state.seq++);
    const visit: GateVisit = {
      id: gateVisitId,
      vehicleRef: input.vehicleRef,
      driverName: input.driverName,
      gateInAt,
      gateOutAt: null,
      recordedBy: gateSamplePeople.guard,
      details: storedDetails(input.details),
      expectedReceipts: input.expectedReceiptIds.map((id) => {
        const choice = this.state.choices.get(id);
        return { id, number: choice?.expectedReceiptNumber ?? id };
      }),
      stop: input.gateStopId
        ? this.gateStops.letIn(input.gateStopId, {
            note: input.letInNote ?? null,
            decidedAt: gateInAt,
          })
        : null,
      dockDoor: input.dockDoorId ? this.gateDoors.doorOfVisit(input.dockDoorId, gateInAt) : null,
    };
    const result: GateVisitResult = {
      commandId: input.commandId,
      gateVisitId,
      gateInAt,
      gateOutAt: null,
    };
    this.state.visits.set(gateVisitId, visit);
    this.state.gateIns.set(input.commandId, { payloadKey: key, result });
    this.gateSlots.arrive(input.expectedReceiptIds);
    return { ok: true, visit: structuredClone(result) };
  }

  async recordGateOut(command: RecordGateOutInput): Promise<GateWriteResult> {
    const parsed = recordGateOutSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    const input = parsed.data;
    const replay = this.state.gateOuts.get(input.commandId);
    const key = input.gateVisitId;
    if (replay) {
      return replay.payloadKey === key
        ? { ok: true, visit: structuredClone(replay.result) }
        : writeRefusal({
            code: 'idempotency_conflict',
            message: 'This command id was used with another payload.',
          });
    }
    const visit = this.state.visits.get(input.gateVisitId);
    if (!visit) {
      return writeRefusal(gateCommandErrors.gateVisitNotFound, 'gateVisitId');
    }
    if (visit.gateOutAt !== null) {
      return writeRefusal(gateCommandErrors.gateVisitAlreadyOut, 'gateVisitId');
    }
    const gateOutAt = this.now().toISOString();
    const updated: GateVisit = { ...visit, gateOutAt };
    this.state.visits.set(visit.id, updated);
    const result: GateVisitResult = {
      commandId: input.commandId,
      gateVisitId: visit.id,
      gateInAt: visit.gateInAt,
      gateOutAt,
    };
    this.state.gateOuts.set(input.commandId, { payloadKey: key, result });
    return { ok: true, visit: structuredClone(result) };
  }

  stops(query?: GateStopsQuery): Promise<GateStops> {
    return Promise.resolve(this.gateStops.page(query));
  }

  stop(gateStopId: string): Promise<GateStop | null> {
    return Promise.resolve(this.gateStops.stop(gateStopId));
  }

  stopReasons(): Promise<GateStopReason[]> {
    return Promise.resolve([...gateSampleStopReasons]);
  }

  holdVehicle(command: HoldVehicleInput): Promise<GateStopWriteResult> {
    return Promise.resolve(this.gateStops.hold(command));
  }

  turnVehicleAway(command: TurnVehicleAwayInput): Promise<GateStopWriteResult> {
    return Promise.resolve(this.gateStops.turnAway(command));
  }

  turnHeldVehicleAway(command: TurnHeldVehicleAwayInput): Promise<GateStopWriteResult> {
    return Promise.resolve(this.gateStops.turnHeldAway(command));
  }

  dockDoors(query?: DockDoorsQuery): Promise<DockDoors> {
    return Promise.resolve(this.gateDoors.list(query));
  }

  saveDockDoor(command: SaveDockDoorInput): Promise<DockDoorWriteResult> {
    return Promise.resolve(this.gateDoors.save(command));
  }

  assignDockDoor(command: AssignDockDoorInput): Promise<AssignDoorWriteResult> {
    return Promise.resolve(this.gateDoors.assign(command));
  }

  async dockSchedule(query: DockScheduleQuery): Promise<DockSchedule> {
    const { slotDate, dockDoorId } = dockScheduleQuerySchema.parse(query);
    const { rows } = this.gateDoors.list({ status: 'active' });
    const doors = rows.filter((door) => dockDoorId === undefined || door.id === dockDoorId);
    return {
      slotDate,
      asOf: this.now().toISOString(),
      doors: doors.map(({ id, code, name, vehicleOnDoor }) => ({
        dockDoor: { id, code, name },
        vehicleOnDoor: this.vehicleOnSchedule(vehicleOnDoor?.gateVisitId),
        slots: this.gateSlots.scheduled(id, slotDate),
      })),
    };
  }

  dockSlot(dockSlotId: string): Promise<DockSlot | null> {
    return Promise.resolve(this.gateSlots.slot(dockSlotId));
  }

  bookDockSlot(command: BookDockSlotInput): Promise<DockSlotWriteResult> {
    return Promise.resolve(this.gateSlots.book(command));
  }

  changeDockSlot(command: ChangeDockSlotInput): Promise<DockSlotWriteResult> {
    return Promise.resolve(this.gateSlots.change(command));
  }

  cancelDockSlot(command: CancelDockSlotInput): Promise<DockSlotWriteResult> {
    return Promise.resolve(this.gateSlots.cancel(command));
  }

  private vehicleOnSchedule(
    gateVisitId: string | undefined,
  ): DockSchedule['doors'][number]['vehicleOnDoor'] {
    const visit = gateVisitId === undefined ? undefined : this.state.visits.get(gateVisitId);
    if (!visit?.dockDoor) return null;
    return {
      gateVisitId: visit.id,
      vehicleRef: visit.vehicleRef,
      expectedReceipts: structuredClone(visit.expectedReceipts),
      assignedAt: visit.dockDoor.assignedAt,
    };
  }

  private isOnSite(expectedReceiptId: string): boolean {
    return [...this.state.visits.values()].some(
      (visit) =>
        visit.gateOutAt === null &&
        visit.expectedReceipts.some((receipt) => receipt.id === expectedReceiptId),
    );
  }

  /** Why these receipts may not come in, the named stop may not be let in, or the door is not free. */
  private arrivalRefusal(input: RecordGateInInput) {
    const { expectedReceiptIds, gateStopId, dockDoorId } = input;
    if (expectedReceiptIds.some((id) => !this.state.choices.has(id))) {
      return writeRefusal(gateCommandErrors.expectedReceiptNotFound, 'expectedReceiptIds');
    }
    if (expectedReceiptIds.some((id) => this.isOnSite(id))) {
      return writeRefusal(gateCommandErrors.expectedReceiptOnSite, 'expectedReceiptIds');
    }
    return (
      this.gateStops.heldReceiptRefusal(expectedReceiptIds, gateStopId) ??
      (gateStopId ? this.gateStops.notHeldRefusal(gateStopId) : undefined) ??
      (dockDoorId ? this.gateDoors.doorRefusal(dockDoorId) : undefined)
    );
  }
}
