import { randomUUID } from 'node:crypto';
import {
  documentHistoryPageSchema,
  historyPipelineFields,
  type DocumentHistoryPage,
  type DocumentHistoryRow,
} from '@loomtiq/contracts';
import { appendAudit, withAuditedTransaction } from '@loomtiq/audit';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  confirmPurchaseOrderCommand,
  saveGoodsReceiptDraftCommand,
  savePurchaseOrderCommand,
} from '../../index';
import {
  readDocumentHistory,
  type DocumentHistoryTarget,
} from '../../application/read-document-history';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  orderBody,
  readerFor,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import {
  draftBody,
  ORDERED_QUANTITIES,
  placeOrder,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const targetOf = (entity: DocumentHistoryTarget['entity'], documentId: string) => ({
  entity,
  documentId,
});

function historyOf(target: DocumentHistoryTarget, query: unknown = {}) {
  return readDocumentHistory(readerFor(home().user, directory), target, query);
}

/** The change sets of a page in the order they come, each with its rows. */
function changeSetsOf(page: DocumentHistoryPage): DocumentHistoryRow[][] {
  const sets = new Map<string, DocumentHistoryRow[]>();
  for (const row of page.rows) {
    sets.set(row.changeSetId, [...(sets.get(row.changeSetId) ?? []), row]);
  }
  return [...sets.values()];
}

/** What a screen would show for one change set: field, before and after. */
function changesOf(rows: readonly DocumentHistoryRow[]) {
  return rows.map((row) => ({ field: row.fieldName, before: row.before, after: row.after }));
}

async function savePurchaseOrder() {
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    savePurchaseOrderCommand(optionsFor(at, directory)),
    orderBody(parties),
  );
  return saved.data.purchaseOrderId;
}

async function confirmPurchaseOrder(purchaseOrderId: string, expectedVersion: number) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    confirmPurchaseOrderCommand(optionsFor(at, directory)),
    { commandId: uuidv7(), purchaseOrderId, expectedVersion },
  );
}

async function confirmedGoodsReceipt() {
  const at = home();
  const caller = await callerWith(at.user);
  const lineIds = await placeOrder(directory, parties);
  const saved = await executeCommand(
    caller,
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds),
  );
  const goodsReceiptId = saved.data.goodsReceiptId;
  await executeCommand(
    caller,
    confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory: new FakeInventory() })),
    {
      commandId: uuidv7(),
      businessDate: HOST_BUSINESS_DATE,
      goodsReceiptId,
      expectedVersion: 1,
    },
  );
  return goodsReceiptId;
}

/**
 * The three rows the write pipeline stores for a save refused as stale. Purchasing commands undo
 * the whole transaction instead, so the test stores them as the pipeline does.
 */
async function storeRefusedStaleSave(purchaseOrderId: string) {
  const at = home();
  await withAuditedTransaction(
    database.app,
    { tenantId: at.user.tenantId, userId: at.user.id, assignment: at.user.assignment },
    database.resolver,
    { type: 'user', id: at.user.id, label: at.user.email },
    (tx) =>
      appendAudit(tx, {
        module: 'purchasing',
        entity: 'purchase_order',
        entityId: purchaseOrderId,
        action: 'update',
        branchId: at.branch.id,
        fields: [
          { field: 'write_outcome', after: 'conflict' },
          { field: 'expected_version', after: 1 },
          { field: 'actual_version', after: 2 },
        ],
      }),
  );
}

describe('purchasing document history', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('INS-T07 TC1 shows the confirm change set first and the save second, each with the person, and no pipeline field', async () => {
    const purchaseOrderId = await savePurchaseOrder();
    await confirmPurchaseOrder(purchaseOrderId, 1);

    const page = await historyOf(targetOf('purchase_order', purchaseOrderId));

    expect(documentHistoryPageSchema.safeParse(page).success).toBe(true);
    const [confirmed, saved, ...older] = changeSetsOf(page);
    expect(older).toHaveLength(0);
    expect(changesOf(confirmed ?? [])).toEqual(
      expect.arrayContaining([
        { field: 'status', before: 'draft', after: 'confirmed' },
        { field: 'number', before: null, after: expect.stringMatching(/^PO-/) },
      ]),
    );
    expect(changesOf(saved ?? [])).toEqual(
      expect.arrayContaining([{ field: 'status', before: null, after: 'draft' }]),
    );
    expect(page.rows.every((row) => row.actorLabel === home().user.email)).toBe(true);
    for (const field of historyPipelineFields) {
      expect(page.rows.map((row) => row.fieldName)).not.toContain(field);
    }
  });

  it('INS-T07 TC1 leaves out a save refused as stale, which changed nothing', async () => {
    const purchaseOrderId = await savePurchaseOrder();
    await expect(confirmPurchaseOrder(purchaseOrderId, 5)).rejects.toMatchObject({
      code: 'WRITE-003',
    });
    await confirmPurchaseOrder(purchaseOrderId, 1);
    const before = await historyOf(targetOf('purchase_order', purchaseOrderId));

    await storeRefusedStaleSave(purchaseOrderId);

    const after = await historyOf(targetOf('purchase_order', purchaseOrderId));
    const shown = after.rows.map((row) => row.fieldName);
    for (const field of ['write_outcome', 'expected_version', 'actual_version']) {
      expect(shown).not.toContain(field);
    }
    expect(after).toEqual(before);
  });

  it('INS-T07 TC2 shows a goods receipt and an expected receipt each its own change sets', async () => {
    const lineIds = await placeOrder(directory, parties);
    const expectedReceiptId = await submitExpected(directory, parties, {
      lineIds,
      arrival: '2026-12-05',
      quantities: ORDERED_QUANTITIES,
    });
    const goodsReceiptId = await confirmedGoodsReceipt();

    const expectedPage = await historyOf(targetOf('expected_receipt', expectedReceiptId));
    const receiptPage = await historyOf(targetOf('goods_receipt', goodsReceiptId));

    const [submitted, savedExpected] = changeSetsOf(expectedPage);
    expect(changeSetsOf(expectedPage)).toHaveLength(2);
    expect(changesOf(submitted ?? [])).toEqual(
      expect.arrayContaining([
        { field: 'status', before: 'draft', after: 'submitted' },
        { field: 'number', before: null, after: expect.stringMatching(/^ER-/) },
      ]),
    );
    expect(changesOf(savedExpected ?? [])).toEqual(
      expect.arrayContaining([{ field: 'status', before: null, after: 'draft' }]),
    );
    const [confirmed, savedReceipt] = changeSetsOf(receiptPage);
    expect(changeSetsOf(receiptPage)).toHaveLength(2);
    expect(changesOf(confirmed ?? [])).toEqual(
      expect.arrayContaining([
        { field: 'status', before: 'draft', after: 'confirmed' },
        { field: 'number', before: null, after: expect.stringMatching(/^GRN-/) },
      ]),
    );
    expect(changesOf(savedReceipt ?? [])).toEqual(
      expect.arrayContaining([{ field: 'supplier_id', before: null, after: parties.supplierId }]),
    );
  });

  it('INS-T07 TC3 does not find a document of another branch, of another tenant, or on the wrong route', async () => {
    const purchaseOrderId = await savePurchaseOrder();
    const goodsReceiptId = await confirmedGoodsReceipt();
    const otherBranch = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1];
    if (!otherBranch || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }
    const notFound = { code: 'WRITE-002', status: 404 };

    for (const outsider of [otherBranch, otherTenant.users.corporate]) {
      const reader = readerFor(outsider, directory);
      await expect(
        readDocumentHistory(reader, targetOf('purchase_order', purchaseOrderId), {}),
      ).rejects.toMatchObject(notFound);
      await expect(
        readDocumentHistory(reader, targetOf('goods_receipt', goodsReceiptId), {}),
      ).rejects.toMatchObject(notFound);
    }
    await expect(historyOf(targetOf('goods_receipt', purchaseOrderId))).rejects.toMatchObject(
      notFound,
    );
    await expect(historyOf(targetOf('expected_receipt', purchaseOrderId))).rejects.toMatchObject(
      notFound,
    );
    await expect(historyOf(targetOf('purchase_order', randomUUID()))).rejects.toMatchObject(
      notFound,
    );
  });

  it('INS-T07 TC4 gives a token and the next page without a repeat, and refuses a made-up token naming pageToken', async () => {
    const purchaseOrderId = await savePurchaseOrder();
    await confirmPurchaseOrder(purchaseOrderId, 1);
    const target = targetOf('purchase_order', purchaseOrderId);
    const whole = await historyOf(target);

    const first = await historyOf(target, { pageSize: 1 });
    const seen: string[] = first.rows.map((row) => row.id);
    let token = first.nextPageToken;
    while (token !== null) {
      const next = await historyOf(target, { pageSize: 1, pageToken: token });
      expect(next.rows.length).toBeLessThanOrEqual(1);
      seen.push(...next.rows.map((row) => row.id));
      token = next.nextPageToken;
    }

    expect(first.nextPageToken).not.toBeNull();
    expect(first.rows.length).toBeLessThanOrEqual(1);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(whole.rows.map((row) => row.id));
    await expect(historyOf(target, { pageToken: 'not-a-token' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'pageToken' })],
    });
  });
});
