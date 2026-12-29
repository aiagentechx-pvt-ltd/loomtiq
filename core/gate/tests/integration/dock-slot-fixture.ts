import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { bookDockSlotCommand, cancelDockSlotCommand, changeDockSlotCommand } from '../../index';
import { gateDockSlot, gateDockSlotExpectedReceipt } from '../../infra/schema';
import {
  callerWith,
  database,
  home,
  storeDoor,
  optionsFor,
  readAs,
  ExpectedReceipts,
} from './gate-fixture';

export const storedSlots = () =>
  readAs(home().user, (tx) => tx.select().from(gateDockSlot).orderBy(gateDockSlot.id));

/** The expected receipts a slot names, each with whether its link is open. */
export async function linksOf(dockSlotId: string): Promise<Map<string, boolean>> {
  const links = await readAs(home().user, (tx) => tx.select().from(gateDockSlotExpectedReceipt));
  return new Map(
    links
      .filter((link) => link.gateDockSlotId === dockSlotId)
      .map((link) => [link.expectedReceiptId, link.open]),
  );
}

/** The slot commands of one test, at one door. A slot is 09:00 to 10:00 for a new receipt unless the test says otherwise. */
export class SlotCommands {
  constructor(
    readonly dockDoorId: string,
    readonly receipts: ExpectedReceipts = new ExpectedReceipts(),
  ) {}

  private slot() {
    return {
      commandId: uuidv7(),
      businessDate: '2026-12-07',
      dockDoorId: this.dockDoorId,
      slotDate: '2026-12-08',
      startTime: '09:00',
      endTime: '10:00',
    };
  }

  book = async (slot: object = {}, granted?: readonly string[]) =>
    executeCommand(
      await callerWith(home().user, granted),
      bookDockSlotCommand(optionsFor(this.receipts)),
      { ...this.slot(), expectedReceiptIds: [this.receipts.add('submitted')], ...slot },
    );

  /** Changes the slot at version 1. */
  change = async (
    slot: { dockSlotId: string; expectedReceiptIds: readonly string[] } & Record<string, unknown>,
    granted?: readonly string[],
  ) =>
    executeCommand(
      await callerWith(home().user, granted),
      changeDockSlotCommand(optionsFor(this.receipts)),
      { ...this.slot(), expectedVersion: 1, ...slot },
    );

  cancel = async (dockSlotId: string, expectedVersion = 1, granted?: readonly string[]) =>
    executeCommand(
      await callerWith(home().user, granted),
      cancelDockSlotCommand({ branchId: home().branch.id }),
      { commandId: uuidv7(), businessDate: '2026-12-07', dockSlotId, expectedVersion },
    );
}

/** Empties the database and gives the branch the door DOCK-1, with the slot commands at it. */
export async function slotsAtFirstDoor(receipts?: ExpectedReceipts): Promise<SlotCommands> {
  await database.reset();
  return new SlotCommands(await storeDoor('DOCK-1'), receipts);
}
