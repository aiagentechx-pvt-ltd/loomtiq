import { dockDoorErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { closeSlotReceipts, lockDockSlot } from '../../infra/dock-slot-repository';
import {
  giveDoor,
  refusalOf,
  stampOf,
  TIME_TO_ASK_FOR_THE_LOCK_MS,
  vehicleOnSite,
} from './dock-door-fixture';
import { linksOf, slotsAtFirstDoor, storedSlots, type SlotCommands } from './dock-slot-fixture';
import { auditedValues, database, home } from './gate-fixture';
import { gateIn, gateInBody, gateInOutcome, receipts, RECORDED } from './let-in-fixture';

describe('the booked slot of a vehicle that is let in', () => {
  let slots: SlotCommands;
  beforeEach(async () => {
    slots = await slotsAtFirstDoor(receipts);
  });

  const book = async (...expectedReceiptIds: string[]) =>
    (await slots.book({ expectedReceiptIds })).data.dockSlotId;
  const newReceipt = () => receipts.add('submitted');

  it('#2031 TC1 TC7 marks the slot arrived with the visit, and frees every receipt of it', async () => {
    const [brought, toCome] = [newReceipt(), newReceipt()];
    const slot = await book(brought, toCome);

    const { gateVisitId } = (await gateIn(gateInBody([brought]))).data;

    expect(await storedSlots()).toMatchObject([
      { id: slot, status: 'arrived', arrivedVisitId: gateVisitId, version: 2 },
    ]);
    expect(await linksOf(slot)).toEqual(
      new Map([
        [brought, false],
        [toCome, false],
      ]),
    );
    const audited = await auditedValues(home().user, slot);
    expect(audited.get('status')).toBe('arrived');
    expect(audited.get('arrived_visit_id')).toBe(gateVisitId);
  });

  it('#2031 TC2 lets the rest of the delivery be booked again', async () => {
    const [brought, toCome] = [newReceipt(), newReceipt()];
    await book(brought, toCome);
    await gateIn(gateInBody([brought]));

    expect(await refusalOf(slots.book({ expectedReceiptIds: [toCome] }))).toBe('done');
  });

  it('#2031 TC3 leaves the slots alone when the vehicle brings another receipt', async () => {
    await book(newReceipt());

    await gateIn(gateInBody([newReceipt()]));

    expect(await storedSlots()).toMatchObject([{ status: 'booked', version: 1 }]);
  });

  it('#2031 TC4 leaves a cancelled slot of the receipt alone', async () => {
    const receipt = newReceipt();
    await slots.cancel(await book(receipt));

    await gateIn(gateInBody([receipt]));

    expect(await storedSlots()).toMatchObject([{ status: 'cancelled', version: 2 }]);
  });

  it('#2031 TC5 keeps the slot booked when the gate-in is refused', async () => {
    const receipt = newReceipt();
    const slot = await book(receipt);
    await giveDoor(await vehicleOnSite(), slots.dockDoorId);

    const refused = await gateInOutcome(gateInBody([receipt], { dockDoorId: slots.dockDoorId }));

    expect(refused).toBe(dockDoorErrors.dockDoorOccupied.code);
    expect(await storedSlots()).toMatchObject([{ status: 'booked', version: 1 }]);
    expect(await linksOf(slot)).toEqual(new Map([[receipt, true]]));
  });

  it('#2031 TC6 marks the slot once when the same gate-in arrives twice', async () => {
    const receipt = newReceipt();
    await book(receipt);
    const body = gateInBody([receipt], { commandId: uuidv7() });

    const [first, second] = [await gateIn(body), await gateIn(body)];

    expect(second.data).toEqual(first.data);
    expect(await storedSlots()).toMatchObject([{ status: 'arrived', version: 2 }]);
  });

  it('#2031 leaves the slot booked when a change takes the receipt out of it first', async () => {
    const [kept, takenOut] = [newReceipt(), newReceipt()];
    const slot = await book(kept, takenOut);
    let gatedIn = Promise.resolve('');

    await asUser(database, home().user, async (tx) => {
      await lockDockSlot(tx, { branchId: home().branch.id, dockSlotId: slot });
      gatedIn = gateInOutcome(gateInBody([takenOut]));
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS));
      const stamp = stampOf(home().user);
      await closeSlotReceipts(tx, { dockSlotId: slot, expectedReceiptIds: [takenOut], stamp });
    });

    expect(await gatedIn).toBe(RECORDED);
    expect(await storedSlots()).toMatchObject([{ status: 'booked' }]);
    expect((await linksOf(slot)).get(kept)).toBe(true);
  });
});
