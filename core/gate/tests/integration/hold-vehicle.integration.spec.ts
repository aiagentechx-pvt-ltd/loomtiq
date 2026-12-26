import { gateCommandErrors, gateStopErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { listRecordAttachments } from '@loomtiq/files';
import { executeCommand } from '@loomtiq/write';
import { holdVehicleCommand } from '../../index';
import {
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  readAs,
  storeVisit,
  VEHICLE_REF,
} from './gate-fixture';
import { uploadPhoto } from './photo-fixture';
import {
  REASON,
  REASON_WITH_NOTE,
  stopBody,
  storedStopLinks,
  storedStops,
  stopOptionsFor,
  stopOutcome,
} from './stop-fixture';

const receipts = new ExpectedReceipts();

async function hold(body: unknown) {
  const caller = await callerWith(home().user);
  return executeCommand(caller, holdVehicleCommand(stopOptionsFor(receipts)), body);
}

const outcomeOf = (body: unknown) => stopOutcome(hold(body));

async function expectNothingStored() {
  expect(await storedStops()).toEqual([]);
  expect(await storedStopLinks()).toEqual([]);
}

describe('hold a vehicle at the gate', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1999 TC1 stops a vehicle with its expected receipts, at the server instant', async () => {
    const ids = [receipts.add('submitted'), receipts.add('submitted')];

    const held = await hold(stopBody(ids, { stoppedAt: '2020-01-01T00:00:00.000Z' }));

    const [stop] = await storedStops();
    expect(stop).toMatchObject({
      id: held.data.gateStopId,
      branchId: home().branch.id,
      status: 'held',
      reasonCode: REASON,
      stoppedByName: home().user.email,
      decidedAt: null,
    });
    expect(stop?.stoppedAt.toISOString()).toBe(held.data.stoppedAt);
    expect(stop?.stoppedAt.getUTCFullYear()).not.toBe(2020);
    const links = await storedStopLinks();
    expect(links.map((link) => [link.expectedReceiptId, link.open])).toEqual(
      ids.map((id) => [id, true]),
    );
    const audit = await auditedValues(home().user, held.data.gateStopId);
    expect(audit.get('reason_code')).toBe(REASON);
    expect(audit.get('vehicle_ref')).toBe(VEHICLE_REF);
    expect(audit.get('expected_receipt_ids')).toEqual(ids);
    expect(audit.has('note')).toBe(false);
  });

  it('#1999 TC2 stops a vehicle that brings no expected receipt', async () => {
    expect(await outcomeOf(stopBody([]))).toBe('held');

    expect(await storedStops()).toHaveLength(1);
    expect(await storedStopLinks()).toEqual([]);
  });

  it('#1999 TC3 refuses an expected receipt that is already on a held vehicle', async () => {
    const id = receipts.add('submitted');
    await hold(stopBody([id]));

    expect(await outcomeOf(stopBody([id]))).toBe(gateStopErrors.expectedReceiptHeld.code);

    expect(await storedStops()).toHaveLength(1);
    expect(await storedStopLinks()).toHaveLength(1);
  });

  it('#1999 TC4 refuses an expected receipt that is on site', async () => {
    const id = receipts.add('submitted');
    await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [id],
      gateInAt: new Date(),
    });

    expect(await outcomeOf(stopBody([id]))).toBe(gateCommandErrors.expectedReceiptOnSite.code);
    await expectNothingStored();
  });

  it('#1999 TC4 refuses a draft, a voided and an unknown expected receipt', async () => {
    const outcomes = [
      await outcomeOf(stopBody([receipts.add('draft')])),
      await outcomeOf(stopBody([receipts.add('voided')])),
      await outcomeOf(stopBody([uuidv7()])),
    ];

    expect(outcomes).toEqual([
      gateCommandErrors.expectedReceiptNotSubmitted.code,
      gateCommandErrors.expectedReceiptNotSubmitted.code,
      gateCommandErrors.expectedReceiptNotFound.code,
    ]);
    await expectNothingStored();
  });

  it('#1999 TC5 refuses a reason that needs a note without one, and a reason not in the list', async () => {
    const outcomes = [
      await outcomeOf(stopBody([], { reasonCode: REASON_WITH_NOTE })),
      await outcomeOf(stopBody([], { reasonCode: 'not_in_the_list' })),
    ];

    expect(outcomes).toEqual([
      gateStopErrors.stopNoteRequired.code,
      gateStopErrors.stopReasonUnknown.code,
    ]);
    await expectNothingStored();
    const note = 'Two seals on the door';
    expect(await outcomeOf(stopBody([], { reasonCode: REASON_WITH_NOTE, note }))).toBe('held');
    expect((await storedStops())[0]?.note).toBe(note);
  });

  it('#1999 TC6 refuses a photo that is no file of the caller, and stores nothing', async () => {
    await expect(hold(stopBody([], { photoFileIds: [uuidv7()] }))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'attachments' }],
    });
    await expectNothingStored();
  });

  it('#1999 TC6 attaches the photos to the stop', async () => {
    const photoFileIds = [await uploadPhoto(), await uploadPhoto()];

    const held = await hold(stopBody([], { photoFileIds }));

    const attached = await readAs(home().user, (tx) =>
      listRecordAttachments(tx, { module: 'gate', entity: 'gate_stop', id: held.data.gateStopId }),
    );
    expect(attached.map((file) => file.attachmentId).sort()).toEqual([...photoFileIds].sort());
  });

  it('#1999 TC7 keeps one stop when the same command is sent again', async () => {
    const body = stopBody([receipts.add('submitted')]);

    const first = await hold(body);
    const retry = await hold(body);

    expect(retry.data).toEqual(first.data);
    expect(await storedStops()).toHaveLength(1);
  });
});
