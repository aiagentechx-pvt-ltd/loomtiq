import { uuidv7 } from '@loomtiq/db';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import { confirmGoodsReceiptCommand, saveGoodsReceiptDraftCommand } from '../../index';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
} from './command-fixture';
import { awaitingQc, FakeInventory } from './fake-inventory';
import { draftBody, placeOrder, storedReceipt, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

function discrepancy(kind: string, value: string, disposition: string) {
  return {
    kind,
    quantity: { value, unit: 'EA' },
    reasonCode: 'count',
    disposition,
    note: null,
    photoFileIds: [],
  };
}

/** Saves a draft whose first line (10 EA ordered) is counted and carries the given discrepancy. */
async function saveDraft(counted: string, found: ReturnType<typeof discrepancy>[]) {
  const at = home();
  const lineIds = await placeOrder(directory, parties);
  const base = draftBody(parties, lineIds);
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    {
      ...base,
      lines: [
        { ...base.lines[0], countedQuantity: { value: counted, unit: 'EA' }, discrepancies: found },
        base.lines[1],
      ],
    },
  );
  return saved.data.goodsReceiptId;
}

/** Someone other than the saver, for counts beyond tolerance. */
function approver() {
  const user = home().tenant.users.company[0];
  if (!user) {
    throw new Error('the fixture needs a company user');
  }
  return user;
}

async function confirm(
  goodsReceiptId: string,
  inventory: FakeInventory,
  options: { commandId?: string; businessDate?: string } = {},
) {
  const at = home();
  return executeCommand(
    await callerWith(approver(), ALL_KEYS),
    confirmGoodsReceiptCommand(optionsFor(at, directory, { granted: ALL_KEYS, inventory })),
    {
      commandId: options.commandId ?? uuidv7(),
      businessDate: options.businessDate ?? '2026-12-02',
      goodsReceiptId,
      expectedVersion: 1,
    },
  );
}

describe('purchasing inspection hold on confirm', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    inventory = new FakeInventory();
  });

  it('#830 TC1 holds the whole line of an excess marked inspect and opens one request', async () => {
    const id = await saveDraft('11', [discrepancy('excess', '1', 'inspect')]);
    await confirm(id, inventory);
    expect(inventory.receiveCalls[0]?.lines[0]).toMatchObject({
      quantity: { value: '11', unit: 'EA' },
      holdForInspection: true,
    });
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]?.lot.quantity).toEqual({ value: '11', unit: 'EA' });
  });

  it('QUA-U6 TC4 sends the stock key, and no list of keys, for a held line without units', async () => {
    const id = await saveDraft('11', [discrepancy('excess', '1', 'inspect')]);
    await confirm(id, inventory);
    expect(inventory.requestCalls[0]).toMatchObject({
      stockKeyId: inventory.results[0]?.lines[0]?.toStockKeyId,
      stockKeys: [],
    });
  });

  it('#830 TC2 holds the line of a short marked inspect at the counted quantity', async () => {
    const id = await saveDraft('8', [discrepancy('short', '2', 'inspect')]);
    await confirm(id, inventory);
    expect(inventory.receiveCalls[0]?.lines[0]).toMatchObject({
      quantity: { value: '8', unit: 'EA' },
      holdForInspection: true,
    });
    expect(inventory.requestCalls).toHaveLength(1);
  });

  it('#830 TC3 does not flag a damaged line marked inspect, and opens no request', async () => {
    const id = await saveDraft('10', [discrepancy('damaged', '2', 'inspect')]);
    await confirm(id, inventory);
    expect(inventory.receiveCalls[0]?.lines[0]).not.toHaveProperty('holdForInspection');
    expect(inventory.receiveCalls[0]?.lines[0]?.quantity).toEqual({ value: '8', unit: 'EA' });
    expect(inventory.requestCalls).toHaveLength(0);
  });

  it('#830 TC4 sends no hold for a short or excess marked accept, return or claim', async () => {
    const decided = [
      ['11', discrepancy('excess', '1', 'accept')],
      ['11', discrepancy('excess', '1', 'return')],
      ['8', discrepancy('short', '2', 'claim')],
    ] as const;
    for (const [counted, found] of decided) {
      await confirm(await saveDraft(counted, [found]), inventory);
    }
    expect(inventory.receiveCalls).toHaveLength(3);
    for (const call of inventory.receiveCalls) {
      expect(call.lines[0]).not.toHaveProperty('holdForInspection');
    }
    expect(inventory.receiveCalls.map((call) => call.lines[0]?.quantity.value)).toEqual([
      '11',
      '10',
      '8',
    ]);
    expect(inventory.requestCalls).toHaveLength(0);
  });

  it('#830 TC5 does not send a line whose accepted quantity is 0', async () => {
    const id = await saveDraft('0', [discrepancy('short', '10', 'inspect')]);
    const result = await confirm(id, inventory);
    expect(inventory.receiveCalls[0]?.lines).toHaveLength(1);
    expect(inventory.receiveCalls[0]?.lines[0]?.quantity.unit).toBe('KG');
    expect(result.data.movementId).not.toBeNull();
    expect(inventory.requestCalls).toHaveLength(0);
  });

  it('#830 TC6 opens one request when the policy already holds the line', async () => {
    const id = await saveDraft('11', [discrepancy('excess', '1', 'inspect')]);
    inventory.landing = (index) =>
      index === 0 ? awaitingQc : { status: 'available', statusReason: null };
    await confirm(id, inventory);
    const { lines } = await storedReceipt(id);
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]?.sourceDocument?.lineId).toBe(lines[0]?.id);
  });

  it('#830 TC7 replays the same command without a second receive, and refuses a changed payload', async () => {
    const id = await saveDraft('11', [discrepancy('excess', '1', 'inspect')]);
    const commandId = uuidv7();
    const first = await confirm(id, inventory, { commandId });
    expect(await confirm(id, inventory, { commandId })).toEqual(first);
    expect(inventory.receiveCalls).toHaveLength(1);
    expect(inventory.receiveCalls[0]?.commandId).toBe(deriveCommandId(commandId, 'receive-stock'));
    expect(inventory.requestCalls).toHaveLength(1);
    await expect(
      confirm(id, inventory, { commandId, businessDate: '2026-12-03' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#830 TC8 leaves the receipt a draft and nothing behind when the request port fails', async () => {
    const id = await saveDraft('11', [discrepancy('excess', '1', 'inspect')]);
    const before = await leftBehind(home().user);
    inventory.failRequest = true;
    await expect(confirm(id, inventory)).rejects.toThrow('request port failed');
    expect(inventory.receiveCalls).toHaveLength(1);
    expect(await leftBehind(home().user)).toEqual(before);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
  });
});
