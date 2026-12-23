import { describe, expect, it } from 'vitest';
import type { SaveExpectedReceiptInput } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { openOrderLineSample, type SampleOpenOrderLine } from './purchasing-sample';
import {
  purchasingReceivingSample,
  receivingSampleLocations,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

const PAGE_SIZE = 50;

function commandIdOf(index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;
}

function countUnitLine(): SampleOpenOrderLine {
  const found = openOrderLineSample.find((row) => row.line.openQuantity.unit === 'H87');
  if (!found) throw new Error('The sample has no open order line in H87.');
  return found;
}

const countLine = countUnitLine();

function saveOf(value: string): SaveExpectedReceiptInput {
  const { supplier, line } = countLine;
  return {
    commandId: commandIdOf(1),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: supplier.id,
    expectedArrivalDate: '2026-12-10',
    supplierDocumentRef: null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: [
      {
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: { value, unit: line.openQuantity.unit },
        supplierLotCode: null,
        units: [],
      },
    ],
  };
}

function memoryApi(): MemoryPurchasingApi {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

async function savedReceipt(api: MemoryPurchasingApi) {
  const saved = await api.saveExpectedReceipt(saveOf('12'));
  if (!saved.ok) throw new Error(saved.failure.message);
  return { expectedReceiptId: saved.result.expectedReceiptId, expectedVersion: 1 };
}

function refusal(code: string, field?: string) {
  const fields = field === undefined ? {} : { fields: [expect.objectContaining({ field })] };
  return { ok: false, failure: { code, ...fields } };
}

describe('memory expected receipts', () => {
  it('#28 TC3 lists the suppliers with open lines by name, and only the lines of one supplier', async () => {
    const api = memoryApi();
    const suppliers = await api.openOrderSuppliers();
    const page = await api.openOrderLines({
      supplierId: countLine.supplier.id,
      pageSize: PAGE_SIZE,
    });

    expect(suppliers.rows.map((row) => row.name)).toEqual(['First Supplier', 'Second Supplier']);
    expect(page.rows.map((row) => [row.openQuantity.unit, row.unitDecimals])).toEqual([
      ['H87', 0],
      ['MTR', 6],
    ]);
  });

  it('#28 TC3 refuses 12.5 on a line counted in whole units and accepts 12', async () => {
    const api = memoryApi();

    expect(await api.saveExpectedReceipt(saveOf('12.5'))).toEqual({
      ok: false,
      failure: {
        code: 'too_many_decimals',
        message: 'The quantity has more decimals than its unit allows.',
        fields: [
          {
            field: 'lines.0.quantity',
            message: 'The quantity has more decimals than its unit allows.',
          },
        ],
      },
    });
    expect(await api.saveExpectedReceipt(saveOf('12'))).toMatchObject({ ok: true });
  });

  it('#28 TC3 refuses a supplier with no open lines, and a line of another supplier', async () => {
    const api = memoryApi();
    const otherSupplier = openOrderLineSample.find(
      ({ supplier }) => supplier.id !== countLine.supplier.id,
    )?.supplier;

    expect(
      await api.saveExpectedReceipt({ ...saveOf('12'), supplierId: commandIdOf(9) }),
    ).toMatchObject(refusal('supplier_inactive', 'supplierId'));
    expect(
      await api.saveExpectedReceipt({ ...saveOf('12'), supplierId: otherSupplier?.id ?? '' }),
    ).toMatchObject(refusal('purchase_order_not_open', 'lines.0.purchaseOrderLineId'));
  });

  it('#28 TC4 returns the same result for a replay and refuses a changed body', async () => {
    const api = memoryApi();
    const first = await api.saveExpectedReceipt(saveOf('12'));

    expect(await api.saveExpectedReceipt(saveOf('12'))).toEqual(first);
    expect(await api.saveExpectedReceipt(saveOf('13'))).toMatchObject(
      refusal('idempotency_conflict'),
    );
  });

  it('#28 TC4 gives a saved receipt its number on submit, once', async () => {
    const api = memoryApi();
    const receipt = await savedReceipt(api);
    expect(await api.expectedReceipt(receipt.expectedReceiptId)).toMatchObject({
      status: 'draft',
      number: null,
    });

    const submit = { commandId: commandIdOf(2), ...receipt };
    const submitted = await api.submitExpectedReceipt(submit);

    expect(submitted).toMatchObject({ ok: true, result: { version: 2 } });
    expect(await api.submitExpectedReceipt(submit)).toEqual(submitted);
    expect(await api.expectedReceipt(receipt.expectedReceiptId)).toMatchObject({
      status: 'submitted',
      number: 'ER-0076',
    });
    expect(await api.submitExpectedReceipt({ ...submit, commandId: commandIdOf(3) })).toMatchObject(
      refusal('WRITE-001', 'expectedReceiptId'),
    );
  });

  it('#28 TC4 refuses a stale version and a missing receipt', async () => {
    const api = memoryApi();
    const receipt = await savedReceipt(api);

    expect(
      await api.submitExpectedReceipt({
        commandId: commandIdOf(2),
        ...receipt,
        expectedVersion: 7,
      }),
    ).toMatchObject(refusal('WRITE-003'));
    expect(
      await api.submitExpectedReceipt({
        commandId: commandIdOf(3),
        expectedReceiptId: commandIdOf(9),
        expectedVersion: 1,
      }),
    ).toMatchObject(refusal('WRITE-002'));
  });

  it('#28 TC4 refuses to void a receipt that receiving has started on', async () => {
    const api = memoryApi();
    const receipt = await savedReceipt(api);
    const [orderLine] = purchasingReceivingSample.purchaseOrder.lines;
    if (!orderLine) throw new Error('The sample order has no line.');
    const draft = await api.saveGoodsReceiptDraft({
      commandId: commandIdOf(4),
      supplierId: countLine.supplier.id,
      expectedReceiptId: receipt.expectedReceiptId,
      deliveryNoteRef: null,
      vehicleRef: null,
      goodsReceiptId: null,
      expectedVersion: null,
      photoFileIds: [],
      lines: [
        {
          lineId: null,
          purchaseOrderLineId: orderLine.lineId,
          countedQuantity: orderLine.openQuantity,
          toLocationId: receivingSampleLocations[0].id,
          lot: null,
          units: [],
          discrepancies: [],
        },
      ],
    });
    expect(draft.ok).toBe(true);

    expect(
      await api.voidExpectedReceipt({ commandId: commandIdOf(2), ...receipt, reason: 'Wrong' }),
    ).toMatchObject(refusal('expected_receipt_in_use', 'expectedReceiptId'));
  });
});
