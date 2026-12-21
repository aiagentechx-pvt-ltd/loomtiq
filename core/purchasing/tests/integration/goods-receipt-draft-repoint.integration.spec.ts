import { eq } from 'drizzle-orm';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { saveGoodsReceiptDraftCommand } from '../../index';
import { goodsReceipt } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
} from './command-fixture';
import { draftBody, placeOrder, submitExpected, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const alreadyOpen = {
  code: 'WRITE-001',
  fields: [
    { field: 'expectedReceiptId', message: purchasingCommandErrors.draftAlreadyOpen.message },
  ],
};

/** Long enough for a save that meets no lock to finish. */
const HOLD_MS = 1500;

function stored(id: string) {
  return readAs(home().user, async (tx) => {
    const rows = await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id));
    return rows[0];
  });
}

describe('re-saving a goods receipt draft onto an expected receipt', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  /** Two submitted expected receipts for one set of order lines, and a draft body for each. */
  async function twoExpectedReceipts() {
    const lineIds = await placeOrder(directory, parties);
    const arrival = '2026-12-02';
    const first = await submitExpected(directory, parties, { lineIds, arrival });
    const second = await submitExpected(directory, parties, { lineIds, arrival });
    const bodyFor = (expectedReceiptId: string | null, overrides = {}) =>
      draftBody(parties, lineIds, { expectedReceiptId, commandId: uuidv7(), ...overrides });
    return { first, second, bodyFor };
  }

  /** Saves a draft. `afterChecks` runs once the expected receipt is locked and found free, before the draft is written. */
  async function save(body: object, afterChecks: () => Promise<void> = () => Promise.resolve()) {
    const at = home();
    const options = optionsFor(at, directory);
    const { lookupSuppliers } = options.ports;
    const ports: typeof options.ports = {
      ...options.ports,
      lookupSuppliers: async (tx, ids) => {
        await afterChecks();
        return lookupSuppliers(tx, ids);
      },
    };
    return executeCommand(
      await callerWith(at.user),
      saveGoodsReceiptDraftCommand({ ...options, ports }),
      body,
    );
  }

  it('#769 TC1 refuses a re-save onto an expected receipt that has another open draft, and keeps the draft as it was', async () => {
    const { first, bodyFor } = await twoExpectedReceipts();
    await save(bodyFor(first));
    const loose = await save(bodyFor(null));
    const looseId = loose.data.goodsReceiptId;
    await expect(
      save(bodyFor(first, { goodsReceiptId: looseId, expectedVersion: 1 })),
    ).rejects.toMatchObject(alreadyOpen);
    expect(await stored(looseId)).toMatchObject({ expectedReceiptId: null, version: 1 });
  });

  it('#769 TC2 keeps a re-save that does not change the expected receipt', async () => {
    const { first, bodyFor } = await twoExpectedReceipts();
    const withExpected = await save(bodyFor(first));
    const loose = await save(bodyFor(null));
    const again = bodyFor(first, {
      goodsReceiptId: withExpected.data.goodsReceiptId,
      expectedVersion: 1,
    });
    expect((await save(again)).data.version).toBe(2);
    expect((await save(again)).data.version).toBe(2);
    const looseAgain = { goodsReceiptId: loose.data.goodsReceiptId, expectedVersion: 1 };
    expect((await save(bodyFor(null, looseAgain))).data.version).toBe(2);
  });

  it('#769 TC3 moves a draft to an expected receipt with no open draft, and frees the one it left', async () => {
    const { first, second, bodyFor } = await twoExpectedReceipts();
    const saved = await save(bodyFor(first));
    const id = saved.data.goodsReceiptId;
    const move = bodyFor(second, { goodsReceiptId: id, expectedVersion: 1 });
    const moved = await save(move);
    expect(moved.data.version).toBe(2);
    expect((await save(move)).data).toEqual(moved.data);
    expect((await stored(id))?.expectedReceiptId).toBe(second);
    const onFirst = await save(bodyFor(first));
    expect(onFirst.data.goodsReceiptId).not.toBe(id);
  });

  it('#769 TC4 makes a second re-save onto one expected receipt wait for the first, and refuses it', async () => {
    const { first, bodyFor } = await twoExpectedReceipts();
    const one = (await save(bodyFor(null))).data.goodsReceiptId;
    const other = (await save(bodyFor(null))).data.goodsReceiptId;
    let firstHasChecked: () => void = () => undefined;
    const checked = new Promise<void>((resolve) => {
      firstHasChecked = resolve;
    });
    const winning = save(bodyFor(first, { goodsReceiptId: one, expectedVersion: 1 }), async () => {
      firstHasChecked();
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    });
    await checked;
    const [won, refused] = await Promise.allSettled([
      winning,
      save(bodyFor(first, { goodsReceiptId: other, expectedVersion: 1 })),
    ]);
    expect(won.status).toBe('fulfilled');
    expect(refused).toMatchObject({ status: 'rejected', reason: alreadyOpen });
    expect((await stored(one))?.expectedReceiptId).toBe(first);
    expect(await stored(other)).toMatchObject({ expectedReceiptId: null, version: 1 });
  });

  it('#769 TC2 keeps saving a draft that already shares its expected receipt with another from before', async () => {
    const { first, bodyFor } = await twoExpectedReceipts();
    await save(bodyFor(first));
    const doubled = (await save(bodyFor(null))).data.goodsReceiptId;
    await readAs(home().user, (tx) =>
      tx.update(goodsReceipt).set({ expectedReceiptId: first }).where(eq(goodsReceipt.id, doubled)),
    );
    const again = await save(bodyFor(first, { goodsReceiptId: doubled, expectedVersion: 1 }));
    expect(again.data.version).toBe(2);
  });

  it('#769 TC5 answers a stale re-save with the version conflict, not with draft already open', async () => {
    const { first, bodyFor } = await twoExpectedReceipts();
    await save(bodyFor(first));
    const looseId = (await save(bodyFor(null))).data.goodsReceiptId;
    await save(bodyFor(null, { goodsReceiptId: looseId, expectedVersion: 1 }));
    await expect(
      save(bodyFor(first, { goodsReceiptId: looseId, expectedVersion: 1 })),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
  });
});
