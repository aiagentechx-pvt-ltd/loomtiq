import { uuidv7 } from '@loomtiq/db';
import { readInboundBoard } from '../../application/read-board';
import type { PurchasingReadCaller } from '../../application/read-support';
import { createSeries, database, Directory, home, readerFor } from './command-fixture';
import { FakeGate } from './fake-gate';
import { placeOrder, submitExpected, type Parties } from './receiving-fixture';

const BUSINESS_DATE = '2026-12-10';
const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

function boardReaderFor(gate: FakeGate): PurchasingReadCaller {
  const base = readerFor(home().user, directory, () => Promise.resolve(BUSINESS_DATE));
  return {
    ...base,
    ports: {
      ...base.ports,
      ...gate.ports(),
      findNewestGateStops: gate.findNewestGateStops,
      gateStopReasonLabels: new Map([['seal_broken', 'Seal broken']]),
    },
  };
}

async function expectedReceipt(): Promise<string> {
  const lineIds = await placeOrder(directory, parties);
  return submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
}

async function rowsByReceipt(reader: PurchasingReadCaller) {
  const { rows } = await readInboundBoard(reader, {});
  return new Map(rows.map((row) => [row.expectedReceiptId, row]));
}

function turnAway(gate: FakeGate, expectedReceiptId: string): void {
  gate.addStop(expectedReceiptId, {
    gateStopId: uuidv7(),
    status: 'turned_away',
    reasonCode: 'seal_broken',
    stoppedAt: new Date('2026-12-10T04:00:00Z'),
    decidedAt: new Date('2026-12-10T04:10:00Z'),
  });
}

describe('gate stop on the inbound board', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#2008 TC8 shows a turned-away stop on a row still expected, until the vehicle comes in', async () => {
    const gate = new FakeGate();
    const id = await expectedReceipt();
    turnAway(gate, id);

    const turnedAway = (await rowsByReceipt(boardReaderFor(gate))).get(id);

    expect(turnedAway).toMatchObject({
      stage: 'expected',
      gateStop: { status: 'turned_away', reasonLabel: 'Seal broken' },
    });

    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: new Date('2026-12-10T09:00:00Z'),
      gateOutAt: null,
      expectedReceiptIds: [id],
    });

    expect((await rowsByReceipt(boardReaderFor(gate))).get(id)?.gateStop).toBeNull();
  });

  it('#2008 TC1 shows the stop on its own row only', async () => {
    const gate = new FakeGate();
    const [stopped, other] = [await expectedReceipt(), await expectedReceipt()];
    turnAway(gate, stopped);

    const rows = await rowsByReceipt(boardReaderFor(gate));

    expect(rows.get(stopped)?.gateStop?.reasonCode).toBe('seal_broken');
    expect(rows.get(other)?.gateStop).toBeNull();
  });

  it('#2008 TC4 asks gate once for a page of several rows', async () => {
    const gate = new FakeGate();
    await expectedReceipt();
    await expectedReceipt();
    const reader = boardReaderFor(gate);
    const findNewestGateStops = vi.fn(gate.findNewestGateStops);

    const rows = await rowsByReceipt({
      ...reader,
      ports: { ...reader.ports, findNewestGateStops },
    });

    expect(rows.size).toBe(2);
    expect(findNewestGateStops).toHaveBeenCalledTimes(1);
  });

  it('#2008 TC2 shows no stop when the host does not wire gate stops', async () => {
    const gate = new FakeGate();
    const id = await expectedReceipt();
    turnAway(gate, id);
    const base = readerFor(home().user, directory, () => Promise.resolve(BUSINESS_DATE));

    const rows = await rowsByReceipt({ ...base, ports: { ...base.ports, ...gate.ports() } });

    expect(rows.get(id)?.gateStop).toBeNull();
  });
});
