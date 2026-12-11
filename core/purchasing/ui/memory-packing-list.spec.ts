import { describe, expect, it } from 'vitest';
import { orderImportErrors, packingListErrors } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { orderImportSampleFiles } from './memory-packing-list';
import { packingListSampleCommandId, packingListSampleFiles } from './packing-list-sample';
import { receivingSampleIds, receivingSamplePeople } from './purchasing-receiving-sample';

const request = {
  supplierId: receivingSampleIds.supplier,
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'csv' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
  replaces: null,
};

const newApi = () => new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
const fileNamed = (name: string) => new File(['x'], name);

describe('memory packing list', () => {
  it('PUR-T10e TC2 previews a clean sample with every row ready', async () => {
    const outcome = await newApi().previewPackingList({
      request,
      file: fileNamed(packingListSampleFiles.clean),
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.preview.refusedCount).toBe(0);
    expect(outcome.preview.readyCount).toBe(outcome.preview.rows.length);
    expect(outcome.preview.liveReceipt).toBeNull();
  });

  it('PUR-T10e TC3 lists the refused rows of a bad sample with their codes', async () => {
    const outcome = await newApi().previewPackingList({
      request,
      file: fileNamed(packingListSampleFiles.bad),
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const refused = outcome.preview.rows.filter((row) => row.outcome === 'refused');
    expect(refused).toHaveLength(outcome.preview.refusedCount);
    const codes = refused.flatMap((row) => row.issues.map((issue) => issue.code));
    expect(codes).toContain(packingListErrors.lineNotOpen.code);
    expect(codes).toContain('too_many_decimals');
    expect(codes).toContain('unit_not_allowed');
  });

  it('PUR-T10e TC3 fills liveReceipt for a sample whose document is already received', async () => {
    const outcome = await newApi().previewPackingList({
      request,
      file: fileNamed(packingListSampleFiles.liveReceipt),
    });

    expect(outcome.ok && outcome.preview.liveReceipt?.number).toBe('ER-0001');
  });

  it('PUR-T10e TC3 commits the clean sample twice with the same result', async () => {
    const api = newApi();
    const commit = { request: { ...request, commandId: packingListSampleCommandId } };
    const first = await api.commitPackingList({
      ...commit,
      file: fileNamed(packingListSampleFiles.clean),
    });
    const second = await api.commitPackingList({
      ...commit,
      file: fileNamed(packingListSampleFiles.clean),
    });

    expect(first.ok).toBe(true);
    expect(second).toEqual(first);
    if (!first.ok) return;
    const board = await api.inboundBoard({ pageSize: 100, search: first.result.number });
    const row = board.rows.find(
      (entry) => entry.expectedReceiptId === first.result.expectedReceiptId,
    );
    expect(row?.packageCounts.reduce((total, entry) => total + entry.count, 0)).toBe(2);
  });

  it('PUR-T10f TC7 previews a missing mapping with suggestedMapping and clears it when confirmed', async () => {
    const outcome = await newApi().previewPackingList({
      request,
      file: fileNamed(packingListSampleFiles.mappingIncomplete),
    });
    expect(outcome.ok && outcome.preview.suggestedMapping?.fields.quantity).toBe('Qty');
    expect(outcome.ok && outcome.preview.refusedCount).toBeGreaterThan(0);

    const confirmed = await newApi().previewPackingList({
      request: {
        ...request,
        mapping: {
          fields: {
            purchaseOrderNumber: 'Purchase order',
            itemCode: 'Item code',
            packageNumber: 'Package number',
            packageType: 'Package type',
            quantity: 'Qty',
            unit: 'Unit',
          },
          attributes: {},
        },
      },
      file: fileNamed(packingListSampleFiles.mappingIncomplete),
    });
    expect(confirmed.ok && confirmed.preview.refusedCount).toBe(0);
    expect(confirmed.ok && confirmed.preview.suggestedMapping).toBeNull();
  });

  it('PUR-T10e TC3 refuses a commit of a bad sample and a reused command id with other content', async () => {
    const api = newApi();
    const commandId = packingListSampleCommandId;
    const bad = await api.commitPackingList({
      request: { ...request, commandId },
      file: fileNamed(packingListSampleFiles.bad),
    });
    await api.commitPackingList({
      request: { ...request, commandId },
      file: fileNamed(packingListSampleFiles.clean),
    });
    const changed = await api.commitPackingList({
      request: { ...request, commandId, vehicleRef: 'TRUCK-1' },
      file: fileNamed(packingListSampleFiles.clean),
    });

    expect(!bad.ok && bad.failure.code).toBe(packingListErrors.rowsRefused.code);
    expect(!changed.ok && changed.failure.code).toBe('idempotency_conflict');
  });
});

describe('memory order import', () => {
  it('#291 TC2 returns preview issues and refuses a bad commit', async () => {
    const request = {
      sourceSystemKey: 'oms',
      fileFormat: 'csv' as const,
      decimalSeparator: '.' as const,
      dateFormat: 'YYYY-MM-DD' as const,
    };
    const memory = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const fileNamed = (name: string) => new File(['x'], name);

    const clean = await memory.previewOrderImport({
      request,
      file: fileNamed(orderImportSampleFiles.clean),
    });
    expect(clean.ok && clean.preview.refusedCount).toBe(0);

    const bad = await memory.previewOrderImport({
      request,
      file: fileNamed(orderImportSampleFiles.bad),
    });
    const refusedRow = bad.ok ? bad.preview.rows.find((row) => row.outcome === 'refused') : null;
    expect(refusedRow?.issues[0]?.code).toBe(orderImportErrors.itemUnknown.code);

    const first = await memory.commitOrderImport({
      request,
      file: fileNamed(orderImportSampleFiles.clean),
    });
    const second = await memory.commitOrderImport({
      request,
      file: fileNamed(orderImportSampleFiles.clean),
    });
    const refused = await memory.commitOrderImport({
      request,
      file: fileNamed(orderImportSampleFiles.bad),
    });
    expect(first.ok && first.result.orders[0]?.outcome).toBe('created');
    expect(second.ok && second.result.orders[0]?.outcome).toBe('replayed');
    expect(second.ok && second.result.orders[0]?.purchaseOrderId).toBe(
      first.ok ? first.result.orders[0]?.purchaseOrderId : null,
    );
    expect(!refused.ok && refused.failure.code).toBe(orderImportErrors.rowsRefused.code);
  });
});
