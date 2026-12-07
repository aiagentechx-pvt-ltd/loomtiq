import { describe, expect, it, vi } from 'vitest';
import {
  purchasingCommandErrors,
  purchasingCommandPaths,
  purchasingReadPaths,
  waitingReadPaths,
  type ConfirmGoodsReceiptInput,
  type DiscardGoodsReceiptDraftInput,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { httpPurchasingApi } from './http-purchasing-api';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { MemoryPurchasingReadApi } from './memory-purchasing-read-api';
import type { PurchasingApi } from './purchasing-read-api';
import {
  purchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

const commandId = '0199b2a0-7c31-7abc-8def-000000000080';
const goodsReceiptId = '0199b2a0-7c31-7abc-8def-000000000081';

const saveCommand: SaveGoodsReceiptDraftInput = {
  commandId,
  supplierId: receivingSampleIds.supplier,
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  deliveryNoteRef: null,
  vehicleRef: null,
  goodsReceiptId: null,
  expectedVersion: null,
  photoFileIds: [],
  lines: [
    {
      lineId: null,
      purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
      countedQuantity: { value: '100.000', unit: 'PCS' },
      toLocationId: receivingSampleIds.location,
      lot: null,
      units: [],
      discrepancies: [],
    },
  ],
};

const confirmCommand: ConfirmGoodsReceiptInput = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000082',
  businessDate: '2026-12-01',
  goodsReceiptId,
  expectedVersion: 1,
};

const discardCommand: DiscardGoodsReceiptDraftInput = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000083',
  goodsReceiptId,
  expectedVersion: 1,
  reason: 'Wrong delivery',
};

const receiptResult = {
  commandId,
  goodsReceiptId,
  version: 1,
  status: 'draft' as const,
  movementId: null,
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http purchasing api', () => {
  it('PUR-T06 TC1 reads the board and documents from the contract paths', async () => {
    const board = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 2 });
    const { expectedReceipt, purchaseOrder } = purchasingReceivingSample;
    const memory = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const saved = await memory.saveGoodsReceiptDraft(saveCommand);
    expect(saved.ok).toBe(true);
    if (!saved.ok) {
      return;
    }
    const goodsReceipt = await memory.goodsReceipt(saved.receipt.goodsReceiptId);
    expect(goodsReceipt).not.toBeNull();

    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: board }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: expectedReceipt }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: purchaseOrder }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: goodsReceipt }));

    const api = httpPurchasingApi(fetchImpl);
    expect((await api.inboundBoard({ pageSize: 2, stage: 'expected' })).rows).toHaveLength(2);
    expect((await api.expectedReceipt(expectedReceipt.id))?.number).toBe('ER-0001');
    expect((await api.purchaseOrder(purchaseOrder.id))?.number).toBe('PO-0001');
    expect((await api.goodsReceipt(saved.receipt.goodsReceiptId))?.status).toBe('draft');

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${purchasingReadPaths.inboundBoard}?pageSize=2&stage=expected`,
    );
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      purchasingReadPaths.expectedReceipt.replace(
        '{expectedReceiptId}',
        encodeURIComponent(expectedReceipt.id),
      ),
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(
      purchasingReadPaths.purchaseOrder.replace(
        '{purchaseOrderId}',
        encodeURIComponent(purchaseOrder.id),
      ),
    );
    expect(fetchImpl.mock.calls[3]?.[0]).toBe(
      purchasingReadPaths.goodsReceipt.replace(
        '{goodsReceiptId}',
        encodeURIComponent(saved.receipt.goodsReceiptId),
      ),
    );
  });

  it('PUR-T06 TC1 rejects a failed read and a body that fails the schema', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { id: 'not-a-uuid' } }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.inboundBoard({ pageSize: 2 })).rejects.toThrow();
    await expect(api.purchaseOrder(receivingSampleIds.purchaseOrder)).rejects.toThrow();
    expect(await api.expectedReceipt('missing')).toBeNull();
  });

  it('PUR-T01d TC1 reads the inbound summary from the contract path', async () => {
    const summary = {
      businessDate: '2026-12-09',
      expectedToday: 2,
      overdue: 1,
      unloading: 3,
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: summary }));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.inboundSummary()).resolves.toEqual(summary);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(purchasingReadPaths.inboundSummary);
  });

  it('PUR-T01d TC1 rejects a failed summary and a body with a negative count', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          businessDate: '2026-12-09',
          expectedToday: -1,
          overdue: 0,
          unloading: 0,
        },
      }),
    );

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.inboundSummary()).rejects.toThrow('The inbound summary could not be loaded.');
    await expect(api.inboundSummary()).rejects.toThrow();
  });

  it('#122 TC6 reads the waiting status with the expectedReceiptIds query and parses the page', async () => {
    const status = purchasingReceivingSample.waitingStatus;
    const otherId = '0199b2a0-7c31-7abc-8def-000000000090';
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [status] } }));

    const page = await httpPurchasingApi(fetchImpl).waitingStatus([
      receivingSampleIds.expectedReceipt,
      otherId,
    ]);

    expect(page.rows[0]?.amount).toEqual({ amount: '550.00', currency: 'BDT' });
    const query = new URLSearchParams({
      expectedReceiptIds: `${receivingSampleIds.expectedReceipt},${otherId}`,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${waitingReadPaths.status}?${query.toString()}`);
  });

  it('#122 TC7 rejects a waiting status that fails the schema, naming the field', async () => {
    const status = { ...purchasingReceivingSample.waitingStatus, waitingSeconds: -1 };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [status] } }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.waitingStatus([receivingSampleIds.expectedReceipt])).rejects.toThrow(
      /waitingSeconds/,
    );
    await expect(api.waitingStatus([receivingSampleIds.expectedReceipt])).rejects.toThrow(
      'The waiting status could not be loaded.',
    );
  });

  it('PUR-T06 TC2 posts save, confirm and discard to the contract paths', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: receiptResult }));
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { ...receiptResult, status: 'confirmed', movementId: goodsReceiptId } }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { ...receiptResult, status: 'discarded', commandId: discardCommand.commandId } }),
    );

    const api = httpPurchasingApi(fetchImpl);
    expect(await api.saveGoodsReceiptDraft(saveCommand)).toEqual({
      ok: true,
      receipt: receiptResult,
    });
    expect(await api.confirmGoodsReceipt(confirmCommand)).toEqual({
      ok: true,
      receipt: { ...receiptResult, status: 'confirmed', movementId: goodsReceiptId },
    });
    expect(await api.discardGoodsReceiptDraft(discardCommand)).toEqual({
      ok: true,
      receipt: { ...receiptResult, status: 'discarded', commandId: discardCommand.commandId },
    });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(purchasingCommandPaths.goodsReceiptDraft);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(saveCommand);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      purchasingCommandPaths.confirmGoodsReceipt.replace(
        '{goodsReceiptId}',
        encodeURIComponent(goodsReceiptId),
      ),
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(
      purchasingCommandPaths.discardGoodsReceiptDraft.replace(
        '{goodsReceiptId}',
        encodeURIComponent(goodsReceiptId),
      ),
    );
  });

  it('PUR-T06 TC2 returns a structured failure for 409 and 422, and rejects a network error', async () => {
    const fieldFailure = {
      code: purchasingCommandErrors.approvalRequired.code,
      message: purchasingCommandErrors.approvalRequired.message,
      fields: [{ field: 'lines.0', message: purchasingCommandErrors.approvalRequired.message }],
    };
    const samePerson = {
      code: purchasingCommandErrors.samePersonApproval.code,
      message: purchasingCommandErrors.samePersonApproval.message,
      fields: [
        { field: 'goodsReceiptId', message: purchasingCommandErrors.samePersonApproval.message },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(fieldFailure, 409));
    fetchImpl.mockResolvedValueOnce(reply(samePerson, 422));
    fetchImpl.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const api = httpPurchasingApi(fetchImpl);
    expect(await api.confirmGoodsReceipt(confirmCommand)).toEqual({
      ok: false,
      failure: fieldFailure,
    });
    expect(await api.saveGoodsReceiptDraft(saveCommand)).toEqual({
      ok: false,
      failure: samePerson,
    });
    await expect(api.discardGoodsReceiptDraft(discardCommand)).rejects.toThrow('Failed to fetch');
  });

  it('PUR-T06 TC3 fits the purchasing api port', () => {
    const api: PurchasingApi = httpPurchasingApi();
    expect(typeof api.inboundBoard).toBe('function');
    expect(typeof api.saveGoodsReceiptDraft).toBe('function');
  });

  it('PUR-T01e TC4 joins stages with commas in the query string', async () => {
    const board = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 2 });
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: board }));

    const api = httpPurchasingApi(fetchImpl);
    await api.inboundBoard({
      pageSize: 50,
      stages: ['expected', 'unloading', 'in_review'],
      search: 'PO-1',
      arrivalWindow: 'next_7_days',
    });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      '/v1/purchasing/inbound-board?pageSize=50&stages=expected%2Cunloading%2Cin_review&search=PO-1&arrivalWindow=next_7_days',
    );
  });
});
