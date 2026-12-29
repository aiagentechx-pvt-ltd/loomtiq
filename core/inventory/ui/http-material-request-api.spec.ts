import { describe, expect, it, vi } from 'vitest';
import {
  allocationBoardPaths,
  allocationErrors,
  allocationPaths,
  materialRequestPaths,
  requestableItemPaths,
  type AllocateCommand,
  type IssueAgainstRequestCommand,
  type RaiseMaterialRequestCommand,
  type ReleaseReservationsCommand,
} from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { httpMaterialRequestApi } from './http-material-request-api';
import { MemoryMaterialRequestApi } from './memory-material-request-api';
import { materialRequestSample, materialRequestSampleId } from './material-request-sample';

const [firstRequest] = materialRequestSample.requests;
const requestId = firstRequest?.materialRequestId ?? '';
const lineId = firstRequest?.lines[0]?.lineId ?? '';
const otherLineId = firstRequest?.lines[1]?.lineId ?? '';
const commandId = '0199b2a0-7c31-7abc-8def-000000000001';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function dataEnvelope(payload: unknown) {
  return { ['data']: payload };
}

const allocate: AllocateCommand = {
  commandId,
  businessDate: '2026-12-11',
  requestLineIds: [lineId],
};

/** An in-memory API that has allocated the first line, so every reply is valid by the contract. */
async function allocatedMemory() {
  const memory = new MemoryMaterialRequestApi();
  const allocated = await memory.allocate(allocate);
  const reservationId = allocated.lines[0]?.taken[0]?.reservationId ?? '';
  return { memory, allocated, reservationId };
}

describe('http material request api', () => {
  it('MRI-T14 TC1 calls the contract path with the right method and body', async () => {
    const fresh = new MemoryMaterialRequestApi();
    const first = await allocatedMemory();
    const second = await allocatedMemory();
    const release: ReleaseReservationsCommand = {
      commandId,
      reasonCode: 'plan_changed',
      reservationIds: [first.reservationId],
    };
    const issue: IssueAgainstRequestCommand = {
      commandId,
      businessDate: '2026-12-11',
      materialRequestId: requestId,
      lines: [{ reservationId: second.reservationId, quantity: { value: '2', unit: 'MTR' } }],
    };
    const boardQuery = { window: 'next_7_days', pageSize: 10 } as const;
    const replies = [
      await fresh.requests({ pageSize: 10 }),
      await fresh.request(requestId),
      await first.memory.reservations(requestId),
      await fresh.board(boardQuery),
      await fresh.boardSummary('next_14_days'),
      await first.memory.holds({ pageSize: 10 }),
      await fresh.proposal({ requestLineIds: [lineId] }),
      first.allocated,
      await first.memory.release(release),
      await second.memory.issue(issue),
    ];
    const fetchImpl = vi.fn<typeof fetch>();
    for (const payload of replies) {
      fetchImpl.mockResolvedValueOnce(reply(dataEnvelope(payload)));
    }
    const api = httpMaterialRequestApi(fetchImpl);

    await api.requests({ pageSize: 10 });
    await api.request(requestId);
    await api.reservations(requestId);
    await api.board(boardQuery);
    await api.boardSummary('next_14_days');
    await api.holds({ pageSize: 10 });
    await api.proposal({ requestLineIds: [lineId, otherLineId] });
    await api.allocate(allocate);
    await api.release(release);
    await api.issue(issue);

    const calls = fetchImpl.mock.calls;
    expect(calls.map((call) => call[0])).toEqual([
      `${materialRequestPaths.requests}?pageSize=10`,
      materialRequestPaths.request.replace('{materialRequestId}', requestId),
      allocationPaths.requestReservations.replace('{materialRequestId}', requestId),
      `${allocationBoardPaths.board}?window=next_7_days&pageSize=10`,
      `${allocationBoardPaths.summary}?window=next_14_days`,
      `${allocationBoardPaths.holds}?pageSize=10`,
      `${allocationPaths.proposal}?requestLineIds=${lineId}%2C${otherLineId}`,
      allocationPaths.allocate,
      allocationPaths.release,
      allocationPaths.issue,
    ]);
    expect(calls.map((call) => call[1]?.method ?? 'GET')).toEqual([
      ...Array<string>(7).fill('GET'),
      ...Array<string>(3).fill('POST'),
    ]);
    expect(JSON.parse(String(calls[7]?.[1]?.body))).toEqual(allocate);
    expect(JSON.parse(String(calls[8]?.[1]?.body))).toEqual(release);
    expect(JSON.parse(String(calls[9]?.[1]?.body))).toEqual(issue);
  });

  it('MRI-T14 TC1 returns null for an unknown request', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({}, 404));
    expect(await httpMaterialRequestApi(fetchImpl).request('missing')).toBeNull();
  });

  it('MRI-T14 TC2 throws the refusal code and field of a 422', async () => {
    const failure = {
      code: allocationErrors.reservationNotOpen.code,
      message: allocationErrors.reservationNotOpen.message,
      fields: [{ field: 'reservationIds', message: 'not open' }],
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply(failure, 422));
    const refused = await httpMaterialRequestApi(fetchImpl)
      .release({
        commandId,
        reasonCode: 'plan_changed',
        reservationIds: [materialRequestSampleId('reservation', 1)],
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(InventoryCommandFailure);
    expect(refused).toMatchObject({ code: 'reservation_not_open', field: 'reservationIds' });
  });

  it('MRI-T14 TC3 throws on a reply that breaks the contract', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl
      .mockResolvedValueOnce(reply(dataEnvelope({ rows: 'no' })))
      .mockResolvedValueOnce(reply(dataEnvelope({ commandId: 'no' })))
      .mockResolvedValueOnce(reply({}, 500));
    const api = httpMaterialRequestApi(fetchImpl);
    await expect(api.board({ window: 'all', pageSize: 1 })).rejects.toThrow();
    await expect(
      api.issue({ commandId, businessDate: '2026-12-11', materialRequestId: requestId, lines: [] }),
    ).rejects.toThrow();
    await expect(api.boardSummary('next_7_days')).rejects.toThrow();
  });

  it('INS-T04 TC5 posts a raised request to its path, parses the number, and lists items with search and page size', async () => {
    const memory = new MemoryMaterialRequestApi();
    const [item] = materialRequestSample.items;
    const raise: RaiseMaterialRequestCommand = {
      commandId,
      businessDate: '2026-12-11',
      forDocument: null,
      neededBy: '2026-12-12',
      toLocationId: materialRequestSampleId('location', 9),
      lines: [
        { itemId: item?.itemId ?? '', variantId: null, quantity: { value: '20', unit: 'MTR' } },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl
      .mockResolvedValueOnce(reply(dataEnvelope(await memory.raise(raise))))
      .mockResolvedValueOnce(
        reply(dataEnvelope(await memory.requestableItems({ search: 'item-a', pageSize: 50 }))),
      );
    const api = httpMaterialRequestApi(fetchImpl);

    const raised = await api.raise(raise);
    const page = await api.requestableItems({ search: 'item-a', pageSize: 50 });

    expect(raised.number).toBe('MR-00003');
    expect(page.rows.map((row) => row.code)).toEqual(['ITEM-A']);
    const calls = fetchImpl.mock.calls;
    expect(calls[0]?.[0]).toBe(materialRequestPaths.requests);
    expect(calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual(raise);
    expect(calls[1]?.[0]).toBe(`${requestableItemPaths.items}?search=item-a&pageSize=50`);
    expect(calls[1]?.[1]?.method ?? 'GET').toBe('GET');
  });

  it('FGD-T20 TC6 keeps the variants and the handling-unit flag of each listed item', async () => {
    const variant = { id: materialRequestSampleId('item', 9), code: 'V-1', label: 'Variant one' };
    const rows = materialRequestSample.items.map((item, index) => ({
      ...item,
      variants: index === 0 ? [variant] : [],
      handlingUnitTracked: index === 0,
    }));
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(dataEnvelope({ rows, nextPageToken: null })));

    const page = await httpMaterialRequestApi(fetchImpl).requestableItems({ pageSize: 50 });

    expect(page.rows[0]?.variants).toEqual([variant]);
    expect(page.rows.map((row) => row.handlingUnitTracked)).toEqual([true, false]);
  });
});
