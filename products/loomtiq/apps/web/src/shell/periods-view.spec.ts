import type { FinancialPeriod, FinancialYear } from '@loomtiq/contracts';
import { periodRows } from './periods-view';

const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

function year(closedUpTo: number): FinancialYear {
  const periods: FinancialPeriod[] = months.map((month, index) => {
    const m = ((index + 3) % 12) + 1;
    const y = index < 9 ? 2026 : 2027;
    const startsOn = `${String(y)}-${String(m).padStart(2, '0')}-01`;
    return {
      id: `p${String(index + 1)}`,
      label: `${month} ${String(y)}`,
      startsOn,
      endsOn: startsOn,
      status: index < closedUpTo ? 'closed' : 'open',
    };
  });
  return {
    id: 'fy-1',
    label: 'FY 2026-27',
    startsOn: '2026-04-01',
    endsOn: '2027-03-31',
    state: 'open',
    isCurrent: true,
    // Out of order on purpose: rows follow the dates, not the answer's order.
    periods: [...periods].reverse(),
  };
}

const labels = (rows: { label: string }[]) => rows.map((row) => row.label);

describe('periodRows', () => {
  it('centres five periods on the earliest one not closed', () => {
    const { periods, currentId } = periodRows(year(7));
    expect(labels(periods)).toEqual(['Sep 2026', 'Oct 2026', 'Nov 2026', 'Dec 2026', 'Jan 2027']);
    expect(currentId).toBe('p8');
  });

  it('starts at the first period early in the year', () => {
    const { periods, currentId } = periodRows(year(0));
    expect(labels(periods)).toEqual(['Apr 2026', 'May 2026', 'Jun 2026', 'Jul 2026', 'Aug 2026']);
    expect(currentId).toBe('p1');
  });

  it('keeps five rows near the end of the year', () => {
    const { periods } = periodRows(year(11));
    expect(labels(periods)).toEqual(['Nov 2026', 'Dec 2026', 'Jan 2027', 'Feb 2027', 'Mar 2027']);
  });

  it('shows the last five with no current period in a closed year', () => {
    const { periods, currentId } = periodRows(year(12));
    expect(labels(periods)).toEqual(['Nov 2026', 'Dec 2026', 'Jan 2027', 'Feb 2027', 'Mar 2027']);
    expect(currentId).toBeNull();
  });

  it('shows nothing without a year', () => {
    expect(periodRows(null)).toEqual({ periods: [], currentId: null });
  });

  it('treats a soft-closed period as still being worked in', () => {
    const fy = year(3);
    const softened = {
      ...fy,
      periods: fy.periods.map((p) => (p.id === 'p4' ? { ...p, status: 'soft_closed' as const } : p)),
    };
    expect(periodRows(softened).currentId).toBe('p4');
  });
});
