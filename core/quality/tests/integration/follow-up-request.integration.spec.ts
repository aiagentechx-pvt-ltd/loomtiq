import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { rejectReceiptCommand } from '../../application/reject-receipt';
import { readReceiptReleases } from '../../index';
import { receiptOf } from '../../infra/receipt-result-repository';
import { inspectionRequest, inspectionRequestStockKey } from '../../infra/schema';
import { auditedFields, clerk, refusalBody } from './capture-fixtures';
import { decideWith, decisionBodyAt, storedInspectionRequest } from './decide-fixtures';
import { askForMore, followUp, followUpBody } from './follow-up-fixtures';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  home,
  outputBody,
  requestBody,
  storageKeyId,
  variant,
  variantsPort,
} from './request-fixtures';

const RECEIPT = { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' };

describe('the request that follows a decided one', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  /** Makes a request and decides it `inspect_more`. */
  async function decidedRequest(body = requestBody()) {
    const { data: created } = await create(clerk(), body, {
      lookupVariants: variantsPort(),
    });
    await askForMore(created.requestId, 5);
    return created.requestId;
  }

  async function followUpOf(requestId: string) {
    const { data: made } = await followUp(followUpBody(requestId));
    return made.requestId;
  }

  async function storedKeysOf(requestId: string) {
    return asUser(database, clerk(), (tx) =>
      tx
        .select({
          stockKeyId: inspectionRequestStockKey.stockKeyId,
          handlingUnitCode: inspectionRequestStockKey.handlingUnitCode,
          quantityValue: inspectionRequestStockKey.quantityValue,
          quantityUnit: inspectionRequestStockKey.quantityUnit,
          lotCode: inspectionRequestStockKey.lotCode,
        })
        .from(inspectionRequestStockKey)
        .where(eq(inspectionRequestStockKey.requestId, requestId))
        .orderBy(inspectionRequestStockKey.stockKeyId),
    );
  }

  it('#2058 TC1 TC2 keeps what the first request said, its source line included', async () => {
    const { requestId } = await createUnitRequest(clerk(), {
      note: 'Look at the edges',
      priority: 'urgent',
      dueDate: '2026-12-30',
    });
    await askForMore(requestId, 5);
    const first = await storedInspectionRequest(requestId);
    const followUpId = await followUpOf(requestId);
    const followed = await storedInspectionRequest(followUpId);
    expect(followed).toMatchObject({
      kind: first?.kind,
      source: first?.source,
      sourceModule: 'purchasing',
      sourceType: 'goods_receipt',
      sourceId: 'GR-1',
      sourceLineId: 'L-1',
      itemId: first?.itemId,
      variantId: first?.variantId,
      supplierId: first?.supplierId,
      stockKeyId: null,
      lotCode: first?.lotCode,
      lotValue: first?.lotValue,
      lotUnit: first?.lotUnit,
      priority: 'urgent',
      dueDate: '2026-12-30',
      previousRequestId: requestId,
      number: 'INSP-00002',
      note: null,
      version: 1,
    });
    const keys = await storedKeysOf(followUpId);
    expect(keys).toHaveLength(3);
    expect(keys).toEqual(await storedKeysOf(requestId));
  });

  it('#2058 TC2 still refuses a second plain request for the line', async () => {
    await followUpOf(await decidedRequest());
    expect(await refusalBody(create(clerk(), requestBody()))).toMatchObject({
      fields: [{ field: 'sourceDocument' }],
    });
  });

  it('#2058 TC3 follows a request for what a production order made', async () => {
    const requestId = await decidedRequest(outputBody({ variantId: variant.id }));
    expect(await storedInspectionRequest(await followUpOf(requestId))).toMatchObject({
      source: 'production_output',
      sourceType: 'production_order',
      sourceId: 'MO-1',
      sourceLineId: 'L-3',
      variantId: variant.id,
    });
  });

  it('#2058 TC4 keeps the one stock key of a request without handling units', async () => {
    const stockKeyId = uuidv7();
    const followUpId = await followUpOf(await decidedRequest(requestBody({ stockKeyId })));
    expect(await storedInspectionRequest(followUpId)).toMatchObject({ stockKeyId });
    expect(await storedKeysOf(followUpId)).toEqual([]);
  });

  it.each([
    ['ready', 'a quality place', uuidv7()],
    ['requested', 'a storage place', storageKeyId],
  ])('#2058 TC5 is %s when the stock sits in %s', async (state, _place, stockKeyId) => {
    const requestId = await decidedRequest(requestBody({ stockKeyId }));
    expect((await followUp(followUpBody(requestId))).data.state).toBe(state);
  });

  it('#2058 TC6 tells the inspectors once, and not again on a replay', async () => {
    const requestId = await decidedRequest();
    const inspectionRequested = vi.fn(() => Promise.resolve());
    const body = followUpBody(requestId);
    const { data: made } = await followUp(body, { inspectionRequested });
    await followUp(body, { inspectionRequested });
    expect(inspectionRequested).toHaveBeenCalledOnce();
    expect(inspectionRequested).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: made.requestId, number: 'INSP-00002' }),
    );
  });

  it('#2058 TC7 fails for a request that is not decided', async () => {
    const { data: created } = await create(clerk(), requestBody());
    await expect(followUpOf(created.requestId)).rejects.toThrow('INSP-00001');
  });

  it('#2058 TC8 belongs to the receipt of the first request', async () => {
    const requestId = await decidedRequest();
    const first = await storedInspectionRequest(requestId);
    const followed = await storedInspectionRequest(await followUpOf(requestId));
    expect(first && receiptOf(first)).toEqual(RECEIPT);
    expect(followed && receiptOf(followed)).toEqual(RECEIPT);
  });

  it('#2058 TC9 takes its own number when two are made at once', async () => {
    const lineOf = (lineId: string) => requestBody({ sourceDocument: { ...RECEIPT, lineId } });
    const first = await decidedRequest(lineOf('L-1'));
    const second = await decidedRequest(lineOf('L-2'));
    const followUpIds = await Promise.all([followUpOf(first), followUpOf(second)]);
    const stored = await Promise.all(followUpIds.map(storedInspectionRequest));
    expect(stored.map((request) => request?.number).sort()).toEqual(['INSP-00003', 'INSP-00004']);
  });

  it('#2058 TC10 is audited with the request it follows', async () => {
    const requestId = await decidedRequest();
    const followUpId = await followUpOf(requestId);
    expect(await auditedFields('inspection_request', followUpId)).toMatchObject({
      previous_request_id: requestId,
    });
  });

  it('#2058 TC11 cannot be made by a plain create that states a source line', async () => {
    const previousRequestId = await decidedRequest();
    expect(await refusalBody(create(clerk(), requestBody({ previousRequestId })))).toMatchObject({
      fields: [
        {
          field: 'previousRequestId',
          message: 'A request with a source line cannot name a request it follows.',
        },
      ],
    });
    const withoutLine = (previous: string | null) =>
      requestBody({
        source: 'manual',
        sourceDocument: null,
        stockKeyId: uuidv7(),
        previousRequestId: previous,
      });
    const { data: other } = await create(clerk(), withoutLine(null));
    await decideWith(fakeStatusPort(), decisionBodyAt(1)(other.requestId));
    expect((await create(clerk(), withoutLine(other.requestId))).data.state).toBe('ready');
    const stored = await asUser(database, clerk(), (tx) => tx.select().from(inspectionRequest));
    expect(stored).toHaveLength(3);
  });

  it('#2058 TC12 keeps the receipt open until it is released', async () => {
    const followUpId = await followUpOf(
      await decidedRequest(requestBody({ stockKeyId: uuidv7() })),
    );
    const releaseOfReceipt = async () => {
      const releases = await asUser(database, clerk(), (tx) =>
        readReceiptReleases(tx, {
          branchId: branchOf(home(), 0).id,
          goodsReceiptIds: [RECEIPT.id],
        }),
      );
      return releases.get(RECEIPT.id);
    };
    expect(await releaseOfReceipt()).toMatchObject({ openRequests: 1, lastReleasedAt: null });
    await decideWith(fakeStatusPort(), decisionBodyAt(1)(followUpId));
    expect(await releaseOfReceipt()).toMatchObject({
      openRequests: 0,
      lastReleasedAt: expect.any(Date),
    });
  });

  it('#2058 TC13 is rejected with its whole receipt', async () => {
    const requestId = await decidedRequest(requestBody({ stockKeyId: uuidv7() }));
    const followUpId = await followUpOf(requestId);
    const command = rejectReceiptCommand({
      branchId: branchOf(home(), 0).id,
      ports: fakeStatusPort(),
    });
    const { data: outcome } = await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      receipt: RECEIPT,
      reasonCode: 'quality_reject',
    });
    expect(outcome.rejected.map((request) => request.requestId)).toEqual([followUpId]);
    expect(outcome.skipped.map((request) => request.requestId)).toEqual([requestId]);
  });
});
