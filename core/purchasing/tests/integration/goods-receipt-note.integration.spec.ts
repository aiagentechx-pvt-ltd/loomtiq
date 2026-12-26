import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { confirmGoodsReceiptCommand, saveGoodsReceiptDraftCommand } from '../../index';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import {
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  readerFor,
  type Home,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};
const NOTE = 'Two cartons were wet on the outside.';

/** A person of another tenant, at a branch of their own. */
function stranger(): Home {
  const tenant = database.fixture.tenants[1];
  const company = tenant?.companies[0];
  const branch = tenant?.branches.find((candidate) => candidate.companyId === company?.id);
  if (!tenant || !company || !branch) {
    throw new Error('the fixture needs a second tenant with a company and a branch');
  }
  return { tenant, company, branch, user: tenant.users.corporate };
}

async function saveDraft(body: object, at = home()) {
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    body,
  );
  return saved.data;
}

/** Saves a new draft; `resaveBody` is the body of a later save of it, at the version the client has read. */
async function savedWith(header: { note?: string | null }) {
  const unchanged = draftBody(parties, await placeOrder(directory, parties));
  const { goodsReceiptId } = await saveDraft({ ...unchanged, ...header });
  const resaveBody = (change: { note?: string | null; expectedVersion?: number }) => ({
    ...unchanged,
    expectedVersion: 1,
    ...change,
    commandId: uuidv7(),
    goodsReceiptId,
  });
  return { goodsReceiptId, resaveBody };
}

async function noteOf(goodsReceiptId: string) {
  return (await readGoodsReceipt(readerFor(home().user, directory), goodsReceiptId)).note;
}

async function confirm(goodsReceiptId: string, inventory: FakeInventory) {
  const at = home();
  await executeCommand(
    await callerWith(at.user),
    confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory })),
    { commandId: uuidv7(), businessDate: HOST_BUSINESS_DATE, goodsReceiptId, expectedVersion: 1 },
  );
}

/** What was sent to stock, without the ids that differ between any two receipts. */
function postedLines(inventory: FakeInventory) {
  return inventory.receiveCalls.flatMap((call) =>
    call.lines.map(({ itemId, quantity, toLocationId, lot }) => ({
      itemId,
      quantity,
      toLocationId,
      lot,
    })),
  );
}

describe('the note of a goods receipt', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#1743 TC1 saves and reads the note', async () => {
    const { goodsReceiptId } = await savedWith({ note: NOTE });

    expect(await noteOf(goodsReceiptId)).toBe(NOTE);
    expect(await auditedValues(home().user, goodsReceiptId, 'note')).toEqual([NOTE]);
  });

  it('#1743 TC1 replaces the note with the one a later save carries', async () => {
    const { goodsReceiptId, resaveBody } = await savedWith({ note: NOTE });

    await saveDraft(resaveBody({ note: 'All dry.' }));

    expect(await noteOf(goodsReceiptId)).toBe('All dry.');
    expect(await auditedValues(home().user, goodsReceiptId, 'note')).toEqual([NOTE, 'All dry.']);
  });

  it('#1743 TC1 clears the note when a later save sends an empty one', async () => {
    const { goodsReceiptId, resaveBody } = await savedWith({ note: NOTE });

    await saveDraft(resaveBody({ note: '' }));

    expect(await noteOf(goodsReceiptId)).toBeNull();
    expect(await auditedValues(home().user, goodsReceiptId, 'note')).toEqual([NOTE, null]);
  });

  it('#1743 TC1 keeps the note when a client that does not know it saves again', async () => {
    const { goodsReceiptId, resaveBody } = await savedWith({ note: NOTE });

    await saveDraft(resaveBody({}));

    expect(await noteOf(goodsReceiptId)).toBe(NOTE);
    expect(await auditedValues(home().user, goodsReceiptId, 'note')).toEqual([NOTE]);
  });

  it('#1743 TC2 refuses to change the note of a confirmed receipt', async () => {
    const { goodsReceiptId, resaveBody } = await savedWith({ note: NOTE });
    await confirm(goodsReceiptId, new FakeInventory());

    await expect(
      saveDraft(resaveBody({ note: 'Changed later.', expectedVersion: 2 })),
    ).rejects.toMatchObject({
      fields: [{ message: 'The goods receipt is already confirmed.' }],
    });

    expect(await noteOf(goodsReceiptId)).toBe(NOTE);
  });

  it('#1743 TC3 isolates the note by tenant', async () => {
    const { goodsReceiptId, resaveBody } = await savedWith({ note: NOTE });

    await expect(
      readGoodsReceipt(readerFor(stranger().user, directory), goodsReceiptId),
    ).rejects.toThrow(/not found/);
    await expect(saveDraft(resaveBody({ note: 'Not mine.' }), stranger())).rejects.toThrow(
      /not found/,
    );

    expect(await noteOf(goodsReceiptId)).toBe(NOTE);
  });

  it('#1743 TC4 leaves the posting unchanged by a note', async () => {
    const plain = new FakeInventory();
    const noted = new FakeInventory();
    const { goodsReceiptId: plainId } = await savedWith({});
    const { goodsReceiptId: notedId } = await savedWith({ note: NOTE });

    await confirm(plainId, plain);
    await confirm(notedId, noted);

    expect(await noteOf(plainId)).toBeNull();
    expect(postedLines(plain)).toHaveLength(2);
    expect(postedLines(noted)).toEqual(postedLines(plain));
  });
});
