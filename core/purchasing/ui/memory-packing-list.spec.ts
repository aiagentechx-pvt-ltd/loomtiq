import { describe, expect, it } from 'vitest';
import { packingListErrors } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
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
    expect(refused[0]?.issues[0]?.code).toBe(packingListErrors.lineNotOpen.code);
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
