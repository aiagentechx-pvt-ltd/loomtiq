import { describe, expect, it } from 'vitest';
import {
  closeRestErrors,
  purchasingCommandErrors,
  type CloseExpectedReceiptRestInput,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { closeRestBody, startRestClosing, type RestChoice } from './close-rest-logic';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

const BUSINESS_DATE = '2026-12-01';
const { expectedReceipt: expectedReceiptId } = receivingSampleIds;

const pieces = (value: string) => ({ value, unit: 'PCS' });

const claim: RestChoice = {
  decision: 'claim',
  reasonCode: 'supplier_will_not_deliver',
  note: null,
};

/** The in-memory server with one delivery of 86 pieces. */
function apiWithDeliveryOf86(): MemoryPurchasingApi {
  const sample = createPurchasingReceivingSample();
  for (const line of sample.expectedReceipt.lines) {
    line.quantity = pieces('86');
  }
  for (const line of sample.purchaseOrder.lines) {
    line.orderedQuantity = pieces('86');
    line.openQuantity = pieces('86');
  }
  return new MemoryPurchasingApi({
    currentUserId: receivingSamplePeople.counter.id,
    sample,
  });
}

async function saveCount(
  api: MemoryPurchasingApi,
  {
    counted,
    short,
    damaged,
  }: {
    counted: string;
    short?: { value: string; disposition: 'keep_open' | 'claim' };
    /** Damaged goods, all sent back. */
    damaged?: string;
  },
): Promise<string> {
  const saved = await api.saveGoodsReceiptDraft({
    commandId: newCommandId(),
    supplierId: receivingSampleIds.supplier,
    expectedReceiptId,
    deliveryNoteRef: null,
    vehicleRef: null,
    goodsReceiptId: null,
    expectedVersion: null,
    photoFileIds: [],
    lines: [
      {
        lineId: null,
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        countedQuantity: pieces(counted),
        toLocationId: receivingSampleIds.location,
        lot: null,
        units: [],
        discrepancies: [
          ...(short === undefined ? [] : [{ kind: 'short' as const, ...short }]),
          ...(damaged === undefined
            ? []
            : [{ kind: 'damaged' as const, value: damaged, disposition: 'return' as const }]),
        ].map(({ kind, value, disposition }) => ({
          kind,
          quantity: pieces(value),
          reasonCode: 'short_delivery',
          disposition,
          note: null,
          photoFileIds: [],
        })),
      },
    ],
  });
  if (!saved.ok) throw new Error(saved.failure.message);
  return saved.receipt.goodsReceiptId;
}

async function confirm(api: MemoryPurchasingApi, goodsReceiptId: string): Promise<void> {
  const confirmed = await api.confirmGoodsReceipt({
    commandId: newCommandId(),
    businessDate: BUSINESS_DATE,
    goodsReceiptId,
    expectedVersion: 1,
  });
  if (!confirmed.ok) throw new Error(confirmed.failure.message);
}

/** A delivery of 86 with a confirmed part that kept what it missed open. A second person confirms it. */
async function partReceived(counted = '82', keptOpen = '4'): Promise<MemoryPurchasingApi> {
  const api = apiWithDeliveryOf86();
  const goodsReceiptId = await saveCount(api, {
    counted,
    short: { value: keptOpen, disposition: 'keep_open' },
  });
  await confirm(api.withActor(receivingSamplePeople.approver.id, true), goodsReceiptId);
  return api;
}

async function detailOf(api: MemoryPurchasingApi) {
  const expected = await api.expectedReceipt(expectedReceiptId);
  if (!expected) throw new Error('The sample delivery is gone.');
  return expected;
}

async function closingBody(
  api: MemoryPurchasingApi,
  choice: RestChoice = claim,
): Promise<CloseExpectedReceiptRestInput> {
  const closing = startRestClosing(await detailOf(api));
  const body = closeRestBody(
    closing,
    new Map(closing.lines.map(({ line }) => [line.lineId, choice])),
  );
  if (!body) throw new Error('A line of the rest has no choice.');
  return body;
}

async function boardRowOf(api: MemoryPurchasingApi) {
  const { rows } = await api.inboundBoard({ pageSize: 50 });
  return rows.find((row) => row.expectedReceiptId === expectedReceiptId);
}

describe('a delivery received in parts, in memory', () => {
  it('#2112 TC3 keeps what the first part left open, on the line and on the board', async () => {
    const api = await partReceived();

    expect(await detailOf(api)).toMatchObject({
      status: 'submitted',
      lines: [{ progress: { declared: pieces('86'), stillExpected: pieces('4') } }],
    });
    expect(await boardRowOf(api)).toMatchObject({
      stage: 'part_received',
      stillExpectedLineCount: 1,
      stillExpectedPackageCount: 1,
      stillExpectedSince: BUSINESS_DATE,
    });
  });

  it('#2112 TC3 expects nothing more of a shortage that is not kept open', async () => {
    const api = apiWithDeliveryOf86();
    const short = { value: '4', disposition: 'claim' } as const;
    await confirm(api, await saveCount(api, { counted: '82', short }));

    expect(await detailOf(api)).toMatchObject({
      status: 'received',
      lines: [{ progress: { stillExpected: pieces('0') } }],
    });
    await expect(saveCount(api, { counted: '1' })).rejects.toThrow(
      purchasingCommandErrors.nothingStillExpected.message,
    );
  });

  it('#2112 TC4 expects nothing once the rest is closed', async () => {
    const api = await partReceived();
    const body = await closingBody(api);

    const closed = await api.closeExpectedReceiptRest(body);

    expect(closed).toEqual({
      ok: true,
      result: {
        commandId: body.commandId,
        expectedReceiptId,
        version: body.expectedVersion + 1,
        status: 'received',
      },
    });
    expect((await detailOf(api)).lines[0]?.progress?.stillExpected).toEqual(pieces('0'));
    expect(await boardRowOf(api)).toMatchObject({
      stage: 'confirmed',
      stillExpectedLineCount: 0,
      stillExpectedPackageCount: 0,
      stillExpectedSince: null,
    });
  });

  it('#2112 TC5 compares the second draft with the rest', async () => {
    const api = await partReceived();

    const draft = await api.goodsReceipt(await saveCount(api, { counted: '4' }));

    expect(draft?.lines[0]?.expectedQuantity).toEqual(pieces('4'));
  });

  it('#2390 TC5 adds the damaged goods of a part to the rest a clerk closes', async () => {
    const api = apiWithDeliveryOf86();
    const short = { value: '4', disposition: 'keep_open' } as const;
    await confirm(api, await saveCount(api, { counted: '82', short, damaged: '4' }));

    expect(await api.closeExpectedReceiptRest(await closingBody(api))).toMatchObject({
      ok: false,
      failure: { code: purchasingCommandErrors.approvalRequired.code },
    });
  });

  it('#2390 TC5 adds the damaged goods of the parts a clerk confirms', async () => {
    const api = apiWithDeliveryOf86();
    const short = { value: '61', disposition: 'keep_open' } as const;
    await confirm(api, await saveCount(api, { counted: '25', short, damaged: '3' }));

    const second = await saveCount(api, { counted: '61', damaged: '2' });

    expect((await api.goodsReceipt(second))?.needsApproval).toBe(true);
    await expect(confirm(api, second)).rejects.toThrow();
  });

  it('#2112 TC4 refuses a closing that is not all of the rest', async () => {
    const api = await partReceived();
    const body = await closingBody(api);
    const lines = body.lines.map((line) => ({ ...line, quantity: pieces('3') }));

    expect(await api.closeExpectedReceiptRest({ ...body, lines })).toMatchObject({
      ok: false,
      failure: { code: closeRestErrors.restDoesNotMatch.code },
    });
  });

  it('#2112 TC4 refuses a reason that the edition does not have', async () => {
    const api = await partReceived();
    const body = await closingBody(api, { ...claim, reasonCode: 'lost' });

    expect(await api.closeExpectedReceiptRest(body)).toMatchObject({
      ok: false,
      failure: { code: closeRestErrors.restReasonUnknown.code },
    });
  });

  it('#2112 TC4 refuses to close while the next part is a draft', async () => {
    const api = await partReceived();
    const body = await closingBody(api);
    await saveCount(api, { counted: '4' });

    expect(await api.closeExpectedReceiptRest(body)).toMatchObject({
      ok: false,
      failure: { code: purchasingCommandErrors.expectedReceiptInUse.code },
    });
  });

  it('#2112 TC4 finds no rest to close before a part is confirmed', async () => {
    const sample = createPurchasingReceivingSample();
    for (const line of sample.expectedReceipt.lines) {
      line.progress = { declared: line.quantity, stillExpected: line.quantity };
    }
    const api = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
      sample,
    });

    expect(await api.closeExpectedReceiptRest(await closingBody(api))).toMatchObject({
      ok: false,
      failure: { code: purchasingCommandErrors.nothingStillExpected.code },
    });
  });

  it('#2112 TC4 asks for an approver when too much of the delivery will not come', async () => {
    const api = await partReceived('40', '46');
    const asApprover = api.withActor(receivingSamplePeople.approver.id, true);
    const body = await closingBody(api);

    expect(await api.closeExpectedReceiptRest(body)).toMatchObject({
      ok: false,
      failure: { code: purchasingCommandErrors.approvalRequired.code },
    });
    expect(await asApprover.closeExpectedReceiptRest(body)).toMatchObject({
      ok: true,
    });
  });
});
