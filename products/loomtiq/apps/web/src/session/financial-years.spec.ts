import { describe, expect, it, vi } from 'vitest';
import { readFinancialYears } from './financial-years';

const year = {
  id: 'fy27',
  label: 'FY 2026–27',
  startsOn: '2026-04-01',
  endsOn: '2027-03-31',
  state: 'open',
  isCurrent: true,
  periods: [
    {
      id: 'p1',
      label: 'April 2026',
      startsOn: '2026-04-01',
      endsOn: '2026-04-30',
      status: 'closed',
    },
  ],
};

const answer = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('readFinancialYears', () => {
  it('reads the list in the contract shape', async () => {
    const fetchFn = answer({ data: [year] });
    await expect(readFinancialYears(fetchFn)).resolves.toEqual([year]);
    expect(fetchFn).toHaveBeenCalledWith('/auth/financial-years', { credentials: 'same-origin' });
  });

  it('reads a 404 as no years, until the API serves them', async () => {
    await expect(readFinancialYears(answer({ code: 'NOT_FOUND' }, 404))).resolves.toEqual([]);
  });

  it('throws on a refusal and on a body that is not the contract', async () => {
    await expect(readFinancialYears(answer({ code: 'AUTH-001' }, 401))).rejects.toThrow('401');
    await expect(readFinancialYears(answer({ data: [{ id: 'fy27' }] }))).rejects.toThrow();
  });
});
