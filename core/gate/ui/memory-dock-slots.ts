import {
  bookDockSlotSchema,
  cancelDockSlotSchema,
  changeDockSlotSchema,
  dockSlotErrors,
  gateCommandErrors,
  type BookDockSlotInput,
  type CancelDockSlotInput,
  type ChangeDockSlotInput,
  type DockSchedule,
  type DockSlot,
  type DockSlotResult,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { DockSlotWriteResult } from './gate-api';
import { gateSamplePeople } from './gate-sample';
import {
  CommandAnswers,
  invalidCommand,
  isRefusal,
  versionConflict,
  type Refusal,
} from './memory-command-answers';

type DoorNames = DockSlot['dockDoor'];
type ScheduledSlot = DockSchedule['doors'][number]['slots'][number];

export interface MemoryDockSlotsOptions {
  slots: readonly DockSlot[];
  /** Why no slot may be booked on this door. A vehicle on it now is no reason. */
  doorRefusal: (dockDoorId: string) => Refusal | undefined;
  doorNames: (dockDoorId: string) => DoorNames;
  receiptNumber: (expectedReceiptId: string) => string | undefined;
  isOnSite: (expectedReceiptId: string) => boolean;
  now: () => Date;
}

const MINUTES_PER_HOUR = 60;

function minuteOfDay(plainTime: string): number {
  const [hours = '0', minutes = '0'] = plainTime.split(':');
  return Number(hours) * MINUTES_PER_HOUR + Number(minutes);
}

/** The date and the time now at the branch, which is on UTC here. */
function branchClock(now: Date): { date: string; time: string } {
  const [date = '', timeOfDay = ''] = now.toISOString().split('T');
  return { date, time: timeOfDay.slice(0, 'HH:MM'.length) };
}

function slotId(seq: number): string {
  return `0199b2a0-7c31-7abc-8def-34${String(seq).padStart(10, '0')}`;
}

/** The booked slots of the in-memory gate, under the server's rules. */
export class MemoryDockSlots {
  private readonly slots: Map<string, DockSlot>;
  private readonly answers = new CommandAnswers<DockSlotResult>();

  constructor(private readonly options: MemoryDockSlotsOptions) {
    this.slots = new Map(options.slots.map((slot) => [slot.id, structuredClone(slot)]));
  }

  slot(dockSlotId: string): DockSlot | null {
    const slot = this.slots.get(dockSlotId);
    return slot ? this.asNamedNow(slot) : null;
  }

  hasBookedSlot(dockDoorId: string): boolean {
    return this.booked().some((slot) => slot.dockDoor.id === dockDoorId);
  }

  /** The booked slots of a door on a date in time order, each with how late it is now. */
  scheduled(dockDoorId: string, slotDate: string): ScheduledSlot[] {
    return this.booked()
      .filter((slot) => slot.dockDoor.id === dockDoorId && slot.slotDate === slotDate)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((slot) => ({
        slot: this.asNamedNow(slot),
        ...this.lateness(slot),
      }));
  }

  book(command: BookDockSlotInput): DockSlotWriteResult {
    const parsed = bookDockSlotSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    return this.answered('book', parsed.data, () => this.bookSlot(parsed.data));
  }

  change(command: ChangeDockSlotInput): DockSlotWriteResult {
    const parsed = changeDockSlotSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    return this.answered('change', parsed.data, () => this.changeSlot(parsed.data));
  }

  cancel(command: CancelDockSlotInput): DockSlotWriteResult {
    const parsed = cancelDockSlotSchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    return this.answered('cancel', parsed.data, () => this.cancelSlot(parsed.data));
  }

  /** A gate-in closes each booked slot that names one of its receipts, also for the other receipts. */
  arrive(expectedReceiptIds: readonly string[]): void {
    for (const slot of this.booked()) {
      if (slot.expectedReceipts.some((receipt) => expectedReceiptIds.includes(receipt.id))) {
        this.slots.set(slot.id, { ...slot, status: 'arrived', version: slot.version + 1 });
      }
    }
  }

  /** The slot with its door as the door is named now. */
  private asNamedNow(slot: DockSlot): DockSlot {
    return { ...structuredClone(slot), dockDoor: this.options.doorNames(slot.dockDoor.id) };
  }

  private booked(): DockSlot[] {
    return [...this.slots.values()].filter((slot) => slot.status === 'booked');
  }

  private lateness(slot: DockSlot): Pick<ScheduledSlot, 'late' | 'lateMinutes'> {
    const clock = branchClock(this.options.now());
    if (slot.slotDate !== clock.date) {
      return { late: slot.slotDate < clock.date, lateMinutes: null };
    }
    const minutes = minuteOfDay(clock.time) - minuteOfDay(slot.startTime);
    return minutes < 0 ? { late: false, lateMinutes: null } : { late: true, lateMinutes: minutes };
  }

  private answered(
    commandName: string,
    command: { commandId: string },
    handle: () => DockSlotResult | Refusal,
  ): DockSlotWriteResult {
    const outcome = this.answers.once(commandName, command, handle);
    return isRefusal(outcome) ? outcome : { ok: true, slot: outcome };
  }

  private bookSlot(input: BookDockSlotInput): DockSlotResult | Refusal {
    const refusal = this.planRefusal(input);
    if (refusal) {
      return refusal;
    }
    return this.store(input.commandId, {
      ...this.planOf(input),
      id: slotId(this.slots.size + 1),
      status: 'booked',
      version: 1,
      bookedBy: gateSamplePeople.guard,
      bookedAt: this.options.now().toISOString(),
    });
  }

  private changeSlot(input: ChangeDockSlotInput): DockSlotResult | Refusal {
    const current = this.openSlot(input);
    if (isRefusal(current)) {
      return current;
    }
    const refusal = this.planRefusal(input, current.id);
    if (refusal) {
      return refusal;
    }
    return this.store(input.commandId, {
      ...current,
      ...this.planOf(input),
      version: current.version + 1,
    });
  }

  private cancelSlot(input: CancelDockSlotInput): DockSlotResult | Refusal {
    const current = this.openSlot(input);
    if (isRefusal(current)) {
      return current;
    }
    return this.store(input.commandId, {
      ...current,
      status: 'cancelled',
      version: current.version + 1,
    });
  }

  private store(commandId: string, slot: DockSlot): DockSlotResult {
    this.slots.set(slot.id, slot);
    return { commandId, dockSlotId: slot.id, status: slot.status, version: slot.version };
  }

  /** The slot at the version read, while it can still change. */
  private openSlot(input: { dockSlotId: string; expectedVersion: number }): DockSlot | Refusal {
    const slot = this.slots.get(input.dockSlotId);
    if (!slot) {
      return writeRefusal(dockSlotErrors.dockSlotNotFound, 'dockSlotId');
    }
    if (slot.status !== 'booked') {
      return writeRefusal(dockSlotErrors.dockSlotNotOpen, 'dockSlotId');
    }
    return slot.version === input.expectedVersion ? slot : versionConflict();
  }

  private planOf(input: BookDockSlotInput) {
    return {
      dockDoor: this.options.doorNames(input.dockDoorId),
      slotDate: input.slotDate,
      startTime: input.startTime,
      endTime: input.endTime,
      expectedReceipts: input.expectedReceiptIds.map((id) => ({
        id,
        number: this.options.receiptNumber(id) ?? id,
      })),
    };
  }

  /** Why this door, window or receipt may not be booked. A slot that changes does not block itself. */
  private planRefusal(input: BookDockSlotInput, ownSlotId?: string): Refusal | undefined {
    const { dockDoorId, slotDate, startTime, endTime, expectedReceiptIds } = input;
    if (expectedReceiptIds.some((id) => this.options.receiptNumber(id) === undefined)) {
      return writeRefusal(gateCommandErrors.expectedReceiptNotFound, 'expectedReceiptIds');
    }
    if (expectedReceiptIds.some((id) => this.options.isOnSite(id))) {
      return writeRefusal(gateCommandErrors.expectedReceiptOnSite, 'expectedReceiptIds');
    }
    const doorRefusal = this.options.doorRefusal(dockDoorId);
    if (doorRefusal) {
      return doorRefusal;
    }
    const others = this.booked().filter((slot) => slot.id !== ownSlotId);
    const isOverlapping = others.some(
      (slot) =>
        slot.dockDoor.id === dockDoorId &&
        slot.slotDate === slotDate &&
        startTime < slot.endTime &&
        endTime > slot.startTime,
    );
    if (isOverlapping) {
      return writeRefusal(dockSlotErrors.dockSlotOverlap, 'startTime');
    }
    const hasOpenSlot = others.some((slot) =>
      slot.expectedReceipts.some((receipt) => expectedReceiptIds.includes(receipt.id)),
    );
    return hasOpenSlot
      ? writeRefusal(dockSlotErrors.expectedReceiptHasOpenSlot, 'expectedReceiptIds')
      : undefined;
  }
}
