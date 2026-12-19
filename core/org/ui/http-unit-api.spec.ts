import { describe, expect, it, vi } from 'vitest';
import { httpUnitApi } from './http-unit-api';

const COMPANY_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const ZONE_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';

function replyWith(page: unknown): typeof fetch {
  return vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify({ ['data']: page }), { status: 200 })),
  );
}

const page = {
  level: 'branch',
  parentLevel: 'zone',
  rows: [{ id: ZONE_ID, level: 'zone', code: 'Z1', name: 'Zone one', path: [] }],
  nextPageToken: 'next',
};

describe('unit parent options client', () => {
  it('PICK-06 TC9 sends the company, search, page size and page token', async () => {
    const fetchImpl = replyWith(page);
    await httpUnitApi(fetchImpl).parentOptions('branch', '2026-12-01', {
      companyId: COMPANY_ID,
      search: '50%',
      pageSize: 25,
      pageToken: 'abc',
    });
    const [path] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    const url = new URL(String(path), 'http://localhost');
    expect(url.pathname).toBe('/master-data/organisation/units/parent-options');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      level: 'branch',
      asOf: '2026-12-01',
      companyId: COMPANY_ID,
      search: '50%',
      pageSize: '25',
      pageToken: 'abc',
    });
  });

  it('PICK-06 TC9 sends only the level and the date when no page is given', async () => {
    const fetchImpl = replyWith(page);
    await httpUnitApi(fetchImpl).parentOptions('branch', '2026-12-01');
    const [path] = vi.mocked(fetchImpl).mock.calls[0] ?? [];
    const url = new URL(String(path), 'http://localhost');
    expect(Object.fromEntries(url.searchParams)).toEqual({ level: 'branch', asOf: '2026-12-01' });
  });

  it('PICK-06 TC9 reads the next page token from the reply', async () => {
    const result = await httpUnitApi(replyWith(page)).parentOptions('branch', '2026-12-01');
    expect(result.nextPageToken).toBe('next');
    expect(result.rows.map((row) => row.code)).toEqual(['Z1']);
  });
});
