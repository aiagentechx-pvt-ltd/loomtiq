import { describe, expect, it, vi } from 'vitest';
import { stockCountErrors, stockCountPaths } from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { httpStockCountApi } from './http-stock-count-api';
import { MemoryStockCountApi } from './memory-stock-count-api';
import { stockCountSample, stockCountSampleId } from './stock-count-sample';

const [counting, review] = stockCountSample.counts;
const countingId = counting?.stockCountId ?? '';
const reviewId = review?.stockCountId ?? '';
const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const businessDate = '2026-12-11';
const placeId = stockCountSampleId('place', 4);

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function dataEnvelope(payload: unknown) {
  return { ['data']: payload };
}

describe('http stock count api', () => {
  it('CNT-T08 TC1 calls the contract path with the right method and body', async () => {
    const memory = new MemoryStockCountApi();
    const open = { commandId, businessDate, locationIds: [placeId], itemIds: [], blind: false };
    const record = {
      commandId,
      businessDate,
      stockCountId: countingId,
      lines: [
        {
          countLineId: counting?.lines[0]?.countLineId ?? '',
          counted: { value: '9', unit: 'PCE' },
        },
      ],
    };
    const finish = { commandId, businessDate, stockCountId: countingId, expectedVersion: 1 };
    const post = { commandId, businessDate, stockCountId: reviewId, expectedVersion: 1 };
    const cancel = {
      commandId,
      businessDate,
      stockCountId: reviewId,
      expectedVersion: 1,
      reasonCode: 'scope_wrong',
    };
    const replies = [
      await memory.counts({ state: 'review', pageSize: 10 }),
      await memory.sheet(countingId),
      await memory.review(reviewId),
      await memory.open(open),
      await memory.record(record),
      await memory.finish({ ...finish, expectedVersion: 2 }),
      await memory.post(post),
      await new MemoryStockCountApi().cancel(cancel),
    ];
    const fetchImpl = vi.fn<typeof fetch>();
    for (const payload of replies) {
      fetchImpl.mockResolvedValueOnce(reply(dataEnvelope(payload)));
    }
    const api = httpStockCountApi(fetchImpl);

    expect((await api.counts({ state: 'review', pageSize: 10 })).rows).toHaveLength(1);
    expect((await api.sheet(countingId))?.number).toBe('CNT-00001');
    expect((await api.review(reviewId)).number).toBe('CNT-00002');
    expect((await api.open(open)).number).toBe('CNT-00004');
    expect((await api.record(record)).lineCount).toBe(1);
    expect((await api.finish(finish)).state).toBe('review');
    expect((await api.post(post)).movementIds).toHaveLength(1);
    expect((await api.cancel(cancel)).state).toBe('cancelled');

    const calls = fetchImpl.mock.calls;
    expect(calls.map((call) => call[0])).toEqual([
      `${stockCountPaths.counts}?state=review&pageSize=10`,
      stockCountPaths.sheet.replace('{stockCountId}', countingId),
      stockCountPaths.review.replace('{stockCountId}', reviewId),
      stockCountPaths.counts,
      stockCountPaths.record,
      stockCountPaths.finish,
      stockCountPaths.post,
      stockCountPaths.cancel,
    ]);
    expect(calls.map((call) => call[1]?.method ?? 'GET')).toEqual([
      ...Array<string>(3).fill('GET'),
      ...Array<string>(5).fill('POST'),
    ]);
    const bodies = calls.slice(3).map((call) => JSON.parse(String(call[1]?.body)));
    expect(bodies).toEqual([open, record, finish, post, cancel]);
  });

  it('CNT-T08 TC1 returns null for a count sheet the server does not know', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({}, 404));
    expect(await httpStockCountApi(fetchImpl).sheet('missing')).toBeNull();
  });

  it('CNT-T08 TC1 throws on a reply that breaks the contract', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl
      .mockResolvedValueOnce(reply(dataEnvelope({ rows: 'no' })))
      .mockResolvedValueOnce(reply({}, 500));
    const api = httpStockCountApi(fetchImpl);
    await expect(api.counts({ pageSize: 1 })).rejects.toThrow();
    await expect(api.review(reviewId)).rejects.toThrow(reviewId);
  });

  it('CNT-T08 TC2 throws the refusal code and the server field text of a 422', async () => {
    const failure = {
      code: stockCountErrors.stockFrozen.code,
      message: stockCountErrors.stockFrozen.message,
      fields: [{ field: 'locationIds', message: 'STO-A1 is frozen by CNT-00001.' }],
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply(failure, 422));
    const refused = await httpStockCountApi(fetchImpl)
      .open({ commandId, businessDate, locationIds: [placeId], itemIds: [], blind: false })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(InventoryCommandFailure);
    expect(refused).toMatchObject({
      code: 'stock_frozen_by_count',
      message: stockCountErrors.stockFrozen.message,
      field: 'locationIds',
    });
  });
});
