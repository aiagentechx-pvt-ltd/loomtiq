import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { readExpectedReceipt } from '../../application/read-expected-receipt';
import { database, Directory, home, optionsFor, readerFor } from './command-fixture';
import { FakeGate } from './fake-gate';
import { insertExpectedReceipt, insertPass } from './purchasing-fixtures';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const at = () => ({ tenant: home().tenant, branchId: home().branch.id });

const insertSubmitted = () =>
  asUser(database, home().user, (tx) =>
    insertExpectedReceipt(tx, at(), { supplierId, status: 'submitted' }),
  );

async function gateFactsOf(expectedReceiptId: string, gate = new FakeGate()) {
  const reader = {
    ...readerFor(home().user, directory),
    ports: optionsFor(home(), directory, { gate }).ports,
  };
  const { vehicleOnSite, gatePassIssued } = await readExpectedReceipt(reader, expectedReceiptId);
  return { vehicleOnSite, gatePassIssued };
}

function visitOf(expectedReceiptId: string, gateOutAt: Date | null) {
  const gate = new FakeGate();
  gate.addVisit({
    gateVisitId: uuidv7(),
    gateInAt: new Date('2026-12-10T05:00:00Z'),
    gateOutAt,
    expectedReceiptIds: [expectedReceiptId],
  });
  return gate;
}

describe('what the expected receipt read says about the gate', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1195 TC4 answers no vehicle and no pass for a receipt with neither', async () => {
    expect(await gateFactsOf(await insertSubmitted())).toEqual({
      vehicleOnSite: false,
      gatePassIssued: false,
    });
  });

  it('#1195 TC4 answers a vehicle on site only until it is gated out', async () => {
    const id = await insertSubmitted();

    expect(await gateFactsOf(id, visitOf(id, null))).toMatchObject({ vehicleOnSite: true });
    expect(await gateFactsOf(id, visitOf(id, new Date('2026-12-10T07:00:00Z')))).toMatchObject({
      vehicleOnSite: false,
    });
  });

  it('#1195 TC4 answers a pass only for the receipt it was issued for', async () => {
    const withPass = await insertSubmitted();
    const withoutPass = await insertSubmitted();
    await asUser(database, home().user, (tx) =>
      insertPass(tx, at(), { expectedReceiptId: withPass }),
    );

    expect(await gateFactsOf(withPass)).toMatchObject({ gatePassIssued: true });
    expect(await gateFactsOf(withoutPass)).toMatchObject({ gatePassIssued: false });
  });
});
