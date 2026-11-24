import { describe, expect, it } from 'vitest';
import { lqColumnTypes } from './column-types';
import {
  createInfiniteDatasource,
  createServerRowAdapter,
  pageRequest,
} from './server-row-adapter';

describe('server row adapter', () => {
  it('builds a one-page request for the community page model', () => {
    const request = pageRequest(2, 25, [{ colId: 'code', sort: 'asc' }], { code: 'STY' });
    expect(request).toMatchObject({
      page: 2,
      pageSize: 25,
      startRow: 25,
      endRow: 50,
    });
    const adapter = createServerRowAdapter({
      load: async () => ({ rows: [{ code: 'ITM-10428' }], total: 1 }),
    });
    expect(adapter.mode).toBe('page');
  });

  it('maps an infinite getRows call onto the same loader', async () => {
    const seen: unknown[] = [];
    const datasource = createInfiniteDatasource(async (request) => {
      seen.push(request);
      return { rows: [{ code: 'A' }], total: 40 };
    });
    await new Promise<void>((resolve, reject) => {
      datasource.getRows({
        startRow: 0,
        endRow: 25,
        sortModel: [],
        filterModel: null,
        successCallback(rows: unknown[], last?: number) {
          expect(rows).toEqual([{ code: 'A' }]);
          expect(last).toBe(40);
          resolve();
        },
        failCallback() {
          reject(new Error('failed'));
        },
      } as never);
    });
    expect(seen[0]).toMatchObject({ startRow: 0, endRow: 25, page: 1 });
  });

  it('formats date columns in the branch zone', () => {
    const types = lqColumnTypes('Asia/Kolkata');
    const format = types.date.valueFormatter as (params: { value: string }) => string;
    expect(format({ value: '2026-10-26T03:44:00.000Z' })).toBe('26 Oct 2026');
    const formatTime = types.dateTime.valueFormatter as (params: { value: string }) => string;
    expect(formatTime({ value: '2026-10-26T03:44:00.000Z' })).toBe('26 Oct 2026, 09:14');
  });
});
