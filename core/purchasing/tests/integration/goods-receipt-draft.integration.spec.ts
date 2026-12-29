import { eq } from 'drizzle-orm';
import {
  inventoryCommandErrors,
  purchasingCommandErrors,
  receivedUnitErrors,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { findDiscrepancies } from '../../infra/goods-receipt-repository';
import { readExpectedReceipt } from '../../application/read-expected-receipt';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { insertPallet, insertReceivedUnit } from '../../infra/received-unit-repository';
import { lockGoodsReceipt } from '../../infra/unloading-repository';
import {
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
} from '../../infra/schema';
import {
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { insertDeclaredPackage, writerAt } from './purchasing-fixtures';
import { draftBody, placeOrder, submitExpected, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

async function saveDraft(body: object) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    body,
  );
}

function stored(id: string) {
  return readAs(home().user, async (tx) => ({
    receipt: (await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id)))[0],
    lines: await tx
      .select()
      .from(goodsReceiptLine)
      .where(eq(goodsReceiptLine.goodsReceiptId, id))
      .orderBy(goodsReceiptLine.lineNumber),
    discrepancies: await tx.select().from(goodsReceiptDiscrepancy),
  }));
}

async function discard(goodsReceiptId: string) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    discardGoodsReceiptDraftCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      goodsReceiptId,
      expectedVersion: 1,
      reason: 'Counted twice',
    },
  );
}

function openIdOf(expectedReceiptId: string) {
  return readExpectedReceipt(readerFor(home().user, directory), expectedReceiptId).then(
    (detail) => detail.openGoodsReceiptId,
  );
}

function draftsOf(expectedReceiptId: string) {
  return readAs(home().user, (tx) =>
    tx.select().from(goodsReceipt).where(eq(goodsReceipt.expectedReceiptId, expectedReceiptId)),
  );
}

async function expectedWithLines() {
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitExpected(directory, parties, {
    lineIds,
    arrival: '2026-12-02',
  });
  const newDraft = () => draftBody(parties, lineIds, { expectedReceiptId, commandId: uuidv7() });
  return { expectedReceiptId, newDraft };
}

/** One scanned unit on each of the given pallets of a saved draft, as the scan command leaves them. */
async function scanInto(
  tx: AppDatabase,
  receipt: { goodsReceiptId: string; expectedReceiptId: string },
  palletCodes: string[],
): Promise<void> {
  const at = home();
  const writer = writerAt(at.tenant, 0);
  const stamp = { tenantId: at.tenant.id, actorId: at.user.id, at: new Date(), version: 1 };
  const by = { id: at.user.id, name: 'Sample Clerk' };
  const [line] = await tx
    .select({ id: expectedReceiptLine.id })
    .from(expectedReceiptLine)
    .where(eq(expectedReceiptLine.expectedReceiptId, receipt.expectedReceiptId));
  if (!line) {
    throw new Error('The expected receipt has no line to declare a package on.');
  }
  const goodsReceiptRef = { id: receipt.goodsReceiptId, branchId: at.branch.id };
  for (const code of palletCodes) {
    const goodsReceiptPalletId = await insertPallet(tx, {
      goodsReceipt: goodsReceiptRef,
      code,
      typeKey: 'pallet',
      by,
      stamp,
    });
    await insertReceivedUnit(tx, {
      goodsReceipt: goodsReceiptRef,
      expectedReceiptUnitId: await insertDeclaredPackage(tx, writer, {
        expectedReceiptId: receipt.expectedReceiptId,
        expectedReceiptLineId: line.id,
      }),
      goodsReceiptPalletId,
      code: `UNIT-${code}`,
      typeKey: 'box',
      quantity: { value: '1', unit: 'EA' },
      attributes: [],
      by,
      stamp,
    });
  }
}

async function scanOnPallets(
  receipt: { goodsReceiptId: string; expectedReceiptId: string },
  palletCodes: string[],
): Promise<void> {
  await readAs(home().user, (tx) => scanInto(tx, receipt, palletCodes));
}

/** Long enough for a save that started to reach the row lock and wait there. */
const LOCK_WAIT_MS = 300;

/** A day that is not the host's business date: what a wrong browser clock would send. */
const BROWSER_DATE = '2026-12-31';
const WRONG_DATE_BODY = { businessDate: BROWSER_DATE };

function withHostDate(businessDate: string) {
  return { ...optionsFor(home(), directory), businessDate };
}

describe('purchasing goods receipt draft', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#20 TC1 stores the host business date whatever the request body says', async () => {
    const lineIds = await placeOrder(directory, parties);
    const saved = await executeCommand(
      await callerWith(home().user),
      saveGoodsReceiptDraftCommand(withHostDate('2026-12-09')),
      draftBody(parties, lineIds, WRONG_DATE_BODY),
    );
    const { receipt } = await stored(saved.data.goodsReceiptId);
    expect(receipt?.businessDate).toBe('2026-12-09');
    expect(await auditedValues(home().user, saved.data.goodsReceiptId, 'business_date')).toEqual([
      '2026-12-09',
    ]);
  });

  it('#20 TC2 audits the host business date on a discard whatever the request body says', async () => {
    const lineIds = await placeOrder(directory, parties);
    const saved = await saveDraft(draftBody(parties, lineIds));
    const id = saved.data.goodsReceiptId;
    await executeCommand(
      await callerWith(home().user),
      discardGoodsReceiptDraftCommand(withHostDate('2026-12-09')),
      {
        commandId: uuidv7(),
        goodsReceiptId: id,
        expectedVersion: 1,
        reason: 'Counted twice',
        ...WRONG_DATE_BODY,
      },
    );
    expect(await auditedValues(home().user, id, 'business_date')).toEqual([
      HOST_BUSINESS_DATE,
      '2026-12-09',
    ]);
  });

  it('PUR-T04 TC1 stores a draft with exact values, the order units and the last saver', async () => {
    const lineIds = await placeOrder(directory, parties);
    const saved = await saveDraft(draftBody(parties, lineIds));
    const { receipt, lines } = await stored(saved.data.goodsReceiptId);
    expect(receipt).toMatchObject({
      status: 'draft',
      number: null,
      version: 1,
      lastSavedBy: home().user.id,
      createdByName: home().user.email,
    });
    expect(
      lines.map((line) => [line.countedValue, line.expectedValue, line.openValue, line.unit]),
    ).toEqual([
      ['10.000000', '10.000000', '10.000000', 'EA'],
      ['5.000000', '5.000000', '5.000000', 'KG'],
    ]);
  });

  it('#1553 TC1 TC2 stores the dates of a lot and reads them back, null when none were given', async () => {
    const base = draftBody(parties, await placeOrder(directory, parties));
    const lots = [
      { code: 'L-1', attributes: [], manufactureDate: '2026-12-20', expiryDate: '2028-12-20' },
      { code: 'L-2', attributes: [] },
    ];

    const saved = await saveDraft({
      ...base,
      lines: base.lines.map((line, index) => ({ ...line, lot: lots[index] })),
    });

    const { lines } = await readGoodsReceipt(
      readerFor(home().user, directory),
      saved.data.goodsReceiptId,
    );
    expect(lines.map((line) => line.lot)).toEqual([
      lots[0],
      { ...lots[1], manufactureDate: null, expiryDate: null },
    ]);
  });

  it('#1553 TC3 refuses a lot made after it expires', async () => {
    const base = draftBody(parties, await placeOrder(directory, parties));
    const reversed = { manufactureDate: '2028-12-20', expiryDate: '2026-12-20' };

    await expect(
      saveDraft({
        ...base,
        lines: [{ ...base.lines[0], lot: { code: 'L-1', attributes: [], ...reversed } }],
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'lines[0].lot.expiryDate' }] });
  });

  it('#1553 TC3 the database refuses a lot made after it expires, whatever was checked before', async () => {
    const lineIds = await placeOrder(directory, parties);
    const saved = await saveDraft(draftBody(parties, lineIds));

    const attempt = readAs(home().user, (tx) =>
      tx
        .update(goodsReceiptLine)
        .set({ lotManufactureDate: '2028-12-20', lotExpiryDate: '2026-12-20' })
        .where(eq(goodsReceiptLine.goodsReceiptId, saved.data.goodsReceiptId)),
    );
    await expect(attempt).rejects.toMatchObject({
      cause: { constraint: 'goods_receipt_line_lot_dates_chk' },
    });
  });

  it('#1553 TC4 a line with no lot stores no dates', async () => {
    const lineIds = await placeOrder(directory, parties);

    const saved = await saveDraft(draftBody(parties, lineIds));

    const { lines } = await stored(saved.data.goodsReceiptId);
    for (const line of lines) {
      expect(line).toMatchObject({ lotCode: null, lotManufactureDate: null, lotExpiryDate: null });
    }
  });

  it('PUR-T04 TC2 replaces lines on a change, names the last saver on a stale version', async () => {
    const lineIds = await placeOrder(directory, parties);
    const first = await saveDraft(draftBody(parties, lineIds));
    const id = first.data.goodsReceiptId;
    const damaged = {
      kind: 'damaged',
      quantity: { value: '2', unit: 'EA' },
      reasonCode: 'broken',
      disposition: 'return',
      note: null,
      photoFileIds: [],
    };
    const base = draftBody(parties, lineIds);
    const change = {
      ...base,
      goodsReceiptId: id,
      expectedVersion: 1,
      lines: [{ ...base.lines[0], discrepancies: [damaged] }],
    };
    expect((await saveDraft(change)).data.version).toBe(2);
    const after = await stored(id);
    expect(after.lines).toHaveLength(1);
    expect(after.lines[0]?.acceptedValue).toBe('8.000000');
    expect(after.discrepancies).toHaveLength(1);
    await expect(
      saveDraft({ ...change, commandId: uuidv7(), expectedVersion: 1 }),
    ).rejects.toMatchObject({
      code: 'WRITE-003',
      conflict: { changedBy: { displayName: home().user.email } },
    });
  });

  it('#2340 TC1 refuses a discrepancy in another unit than its count and stores nothing', async () => {
    const lineIds = await placeOrder(directory, parties);
    const base = draftBody(parties, lineIds);
    const inUnit = (unit: string) => ({
      kind: 'damaged',
      quantity: { value: '2', unit },
      reasonCode: 'broken',
      disposition: 'return',
      note: null,
      photoFileIds: [],
    });
    const goodsReceiptId = (await saveDraft(base)).data.goodsReceiptId;

    await expect(
      saveDraft({
        ...base,
        commandId: uuidv7(),
        goodsReceiptId,
        expectedVersion: 1,
        lines: [{ ...base.lines[0], discrepancies: [inUnit('EA'), inUnit('KG')] }],
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        {
          field: 'lines.0.discrepancies.1.quantity',
          message: 'A discrepancy needs the unit of its count, EA. This one is in KG.',
        },
      ],
    });
    const after = await stored(goodsReceiptId);
    expect(after.receipt?.version).toBe(1);
    expect(after.lines).toHaveLength(base.lines.length);
  });

  it('PUR-F1 TC1 reads a line discrepancies in the order they were entered after more saves', async () => {
    const lineIds = await placeOrder(directory, parties);
    const discrepancy = (note: string) => ({
      kind: 'damaged',
      quantity: { value: '1', unit: 'EA' },
      reasonCode: 'broken',
      disposition: 'return',
      note,
      photoFileIds: [],
    });
    const base = draftBody(parties, lineIds);
    const lines = [
      { ...base.lines[0], discrepancies: ['A', 'B', 'C'].map(discrepancy) },
      ...base.lines.slice(1),
    ];
    const first = await saveDraft({ ...base, lines });
    const id = first.data.goodsReceiptId;
    for (const expectedVersion of [1, 2]) {
      await saveDraft({ ...base, commandId: uuidv7(), goodsReceiptId: id, expectedVersion, lines });
    }
    const saved = await stored(id);
    const rows = await readAs(home().user, (tx) =>
      findDiscrepancies(
        tx,
        saved.lines.map((line) => line.id),
      ),
    );
    expect(rows.map((row) => row.note)).toEqual(['A', 'B', 'C']);
  });

  it('PUR-T04 TC2 refuses a change to a confirmed receipt', async () => {
    const lineIds = await placeOrder(directory, parties);
    const saved = await saveDraft(draftBody(parties, lineIds));
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      confirmGoodsReceiptCommand(optionsFor(at, directory)),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        goodsReceiptId: saved.data.goodsReceiptId,
        expectedVersion: 1,
      },
    );
    const change = {
      ...draftBody(parties, lineIds),
      goodsReceiptId: saved.data.goodsReceiptId,
      expectedVersion: 2,
    };
    await expect(saveDraft(change)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'goodsReceiptId' }],
    });
  });

  it('PUR-T04 TC3 refuses lines that cannot be kept', async () => {
    const lineIds = await placeOrder(directory, parties);
    const draftOrderLines = await placeOrder(directory, parties, false);
    const base = draftBody(parties, lineIds);
    const first = base.lines[0];
    const oneLine = (override: object) => ({ lines: [{ ...first, ...override }] });
    const unsupported = inventoryCommandErrors.notSupportedYet.message;
    const unit = {
      typeKey: 'box',
      quantity: { value: '1', unit: 'EA' },
      code: null,
      attributes: [],
      matchesDeclaredUnitId: null,
    };
    const refusals: Array<[object, string, string]> = [
      [
        oneLine({ countedQuantity: { value: '10', unit: 'KG' } }),
        'lines.0.purchaseOrderLineId',
        purchasingCommandErrors.unitNotAllowed.message,
      ],
      [
        draftBody(parties, draftOrderLines),
        'lines.0.purchaseOrderLineId',
        purchasingCommandErrors.purchaseOrderNotOpen.message,
      ],
      [
        draftBody({ ...parties, supplierId: directory.add('SUP-2') }, lineIds),
        'lines.0.purchaseOrderLineId',
        purchasingCommandErrors.purchaseOrderNotOpen.message,
      ],
      [oneLine({ units: [unit] }), 'lines.0.units', unsupported],
      [oneLine({ toLocationId: uuidv7() }), 'lines.0.toLocationId', 'The location was not found.'],
    ];
    for (const [overrides, field, message] of refusals) {
      await expect(saveDraft({ ...base, ...overrides, commandId: uuidv7() })).rejects.toMatchObject(
        {
          code: 'WRITE-001',
          fields: [{ field, message }],
        },
      );
    }
  });

  it('#1110 TC2 refuses a new and a changed draft that name a line id of another draft', async () => {
    const lineIds = await placeOrder(directory, parties);
    const first = await saveDraft(draftBody(parties, lineIds));
    const second = await saveDraft(draftBody(parties, lineIds));
    const before = [
      await stored(first.data.goodsReceiptId),
      await stored(second.data.goodsReceiptId),
    ];
    const lines = draftBody(parties, lineIds).lines.map((line, index) => ({
      ...line,
      lineId: before[0]?.lines[index]?.id,
    }));
    const change = { goodsReceiptId: second.data.goodsReceiptId, expectedVersion: 1 };
    for (const target of [{}, change]) {
      await expect(
        saveDraft(draftBody(parties, lineIds, { lines, ...target })),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [
          {
            field: 'lines',
            message: 'A line id is already in use. Send a new line without an id.',
          },
        ],
      });
    }
    expect([
      await stored(first.data.goodsReceiptId),
      await stored(second.data.goodsReceiptId),
    ]).toEqual(before);
    expect(await readAs(home().user, (tx) => tx.select().from(goodsReceipt))).toHaveLength(2);
  });

  it('#1110 TC3 saves a draft with new line ids, and again with the same ids', async () => {
    const lineIds = await placeOrder(directory, parties);
    const body = draftBody(parties, lineIds);
    const lines = body.lines.map((line) => ({ ...line, lineId: uuidv7() }));
    const saved = await saveDraft({ ...body, lines });
    const { goodsReceiptId } = saved.data;
    await saveDraft({ ...body, commandId: uuidv7(), goodsReceiptId, expectedVersion: 1, lines });
    expect((await stored(goodsReceiptId)).lines.map((line) => line.id)).toEqual(
      lines.map((line) => line.lineId),
    );
  });

  it('#208 TC1 names the open draft on the expected receipt, and null when there is none', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    expect(await openIdOf(expectedReceiptId)).toBeNull();
    const saved = await saveDraft(newDraft());
    expect(await openIdOf(expectedReceiptId)).toBe(saved.data.goodsReceiptId);
  });

  it('#208 TC2 refuses a second new draft while one is open and writes nothing', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    await saveDraft(newDraft());
    await expect(saveDraft(newDraft())).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'expectedReceiptId', message: purchasingCommandErrors.draftAlreadyOpen.message },
      ],
    });
    expect(await draftsOf(expectedReceiptId)).toHaveLength(1);
  });

  it('#208 TC3 keeps exactly one draft when two new drafts are saved at once', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    const outcomes = await Promise.allSettled([saveDraft(newDraft()), saveDraft(newDraft())]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(await draftsOf(expectedReceiptId)).toHaveLength(1);
  });

  it('#208 TC4 reads null after a discard and accepts a new draft', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    const first = await saveDraft(newDraft());
    await discard(first.data.goodsReceiptId);
    expect(await openIdOf(expectedReceiptId)).toBeNull();
    const second = await saveDraft(newDraft());
    expect(await openIdOf(expectedReceiptId)).toBe(second.data.goodsReceiptId);
  });

  it('PUR-F3 TC1 refuses a change of expected receipt once units are scanned, naming the pallets', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    const saved = await saveDraft(newDraft());
    const goodsReceiptId = saved.data.goodsReceiptId;
    const palletCodes = ['PAL-1', 'PAL-2', 'PAL-3', 'PAL-4', 'PAL-5', 'PAL-6', 'PAL-7'];
    await scanOnPallets({ goodsReceiptId, expectedReceiptId }, palletCodes);
    const other = await expectedWithLines();
    const refused = {
      code: 'WRITE-001',
      refusalCode: receivedUnitErrors.expectedReceiptHasReceivedUnits.code,
      fields: [
        {
          field: 'expectedReceiptId',
          message: expect.stringContaining('PAL-1, PAL-2, PAL-3, PAL-4, PAL-5 and 2 more'),
        },
      ],
    };
    for (const expectedReceiptChange of [null, other.expectedReceiptId]) {
      await expect(
        saveDraft({
          ...newDraft(),
          expectedReceiptId: expectedReceiptChange,
          goodsReceiptId,
          expectedVersion: 1,
        }),
      ).rejects.toMatchObject(refused);
    }
    const kept = await stored(goodsReceiptId);
    expect(kept.receipt?.expectedReceiptId).toBe(expectedReceiptId);
    expect(kept.receipt?.version).toBe(1);
  });

  it('PUR-F3 TC2 changes the expected receipt of a draft with no scanned units', async () => {
    const { newDraft } = await expectedWithLines();
    const saved = await saveDraft(newDraft());
    const cleared = await saveDraft({
      ...newDraft(),
      expectedReceiptId: null,
      goodsReceiptId: saved.data.goodsReceiptId,
      expectedVersion: 1,
    });
    expect(cleared.data.version).toBe(2);
    expect((await stored(saved.data.goodsReceiptId)).receipt?.expectedReceiptId).toBeNull();
  });

  it('PUR-F3 TC3 saves a draft with scanned units under the same expected receipt, and replays a repeated save', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    const saved = await saveDraft(newDraft());
    const goodsReceiptId = saved.data.goodsReceiptId;
    await scanOnPallets({ goodsReceiptId, expectedReceiptId }, ['PAL-1']);
    const again = { ...newDraft(), goodsReceiptId, expectedVersion: 1 };
    const second = await saveDraft(again);
    expect(second.data.version).toBe(2);
    expect((await saveDraft(again)).data).toEqual(second.data);
    expect((await stored(goodsReceiptId)).receipt?.expectedReceiptId).toBe(expectedReceiptId);
  });

  it('PUR-F3 TC1 answers a stale save with the version conflict, not with the advice to discard', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    const saved = await saveDraft(newDraft());
    const goodsReceiptId = saved.data.goodsReceiptId;
    await saveDraft({ ...newDraft(), goodsReceiptId, expectedVersion: 1 });
    await scanOnPallets({ goodsReceiptId, expectedReceiptId }, ['PAL-1']);
    await expect(
      saveDraft({ ...newDraft(), expectedReceiptId: null, goodsReceiptId, expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
  });

  it('PUR-F3 TC1 sees a unit that was being recorded while the save waited on the row lock', async () => {
    const { expectedReceiptId, newDraft } = await expectedWithLines();
    const saved = await saveDraft(newDraft());
    const goodsReceiptId = saved.data.goodsReceiptId;
    const waiting: Promise<unknown>[] = [];
    await readAs(home().user, async (tx) => {
      await lockGoodsReceipt(tx, goodsReceiptId);
      waiting.push(
        saveDraft({
          ...newDraft(),
          expectedReceiptId: null,
          goodsReceiptId,
          expectedVersion: 1,
        }).then(
          () => 'saved',
          (error: unknown) => error,
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS));
      await scanInto(tx, { goodsReceiptId, expectedReceiptId }, ['PAL-1']);
    });
    expect(await waiting[0]).toMatchObject({
      refusalCode: receivedUnitErrors.expectedReceiptHasReceivedUnits.code,
    });
    expect((await stored(goodsReceiptId)).receipt?.expectedReceiptId).toBe(expectedReceiptId);
  });
});
