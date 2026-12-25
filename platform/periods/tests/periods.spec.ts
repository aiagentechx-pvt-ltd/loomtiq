import {
  addDaysToBusinessDate,
  addMonthsToBusinessDate,
  assertBusinessDate,
  assertPostable,
  assertTransition,
  buildMonthlyFiscalYear,
  daysBetween,
  PeriodError,
  type PeriodRights,
} from '../src';

const everything: PeriodRights = { can: () => true };
const nothing: PeriodRights = { can: () => false };
const only = (...held: string[]): PeriodRights => ({ can: (right) => held.includes(right) });

function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof PeriodError ? error.code : 'other';
  }
}

describe('monthly fiscal year', () => {
  it('builds a January to December year with a leap February', () => {
    const year = buildMonthlyFiscalYear(1, 2024);
    expect(year).toMatchObject({
      label: 'FY24',
      endYear: 2024,
      startsOn: '2024-01-01',
      endsOn: '2024-12-31',
    });
    expect(year.periods).toHaveLength(12);
    expect(year.periods[1]).toEqual({ periodNo: 2, startsOn: '2024-02-01', endsOn: '2024-02-29' });
  });

  it('builds an April to March year labelled by the year it ends', () => {
    const year = buildMonthlyFiscalYear(4, 2026);
    expect(year).toMatchObject({
      label: 'FY27',
      endYear: 2027,
      startsOn: '2026-04-01',
      endsOn: '2027-03-31',
    });
    expect(year.periods[11]).toEqual({
      periodNo: 12,
      startsOn: '2027-03-01',
      endsOn: '2027-03-31',
    });
  });

  it('refuses a bad start month or year', () => {
    expect(codeOf(() => buildMonthlyFiscalYear(0, 2026))).toBe('invalid_calendar');
    expect(codeOf(() => buildMonthlyFiscalYear(13, 2026))).toBe('invalid_calendar');
    expect(codeOf(() => buildMonthlyFiscalYear(4, 2026.5))).toBe('invalid_calendar');
  });
});

describe('business date', () => {
  it('accepts a plain calendar date and refuses anything else', () => {
    expect(codeOf(() => assertBusinessDate('2026-02-28'))).toBeNull();
    expect(codeOf(() => assertBusinessDate('2024-02-29'))).toBeNull();
    expect(codeOf(() => assertBusinessDate('2026-02-30'))).toBe('invalid_date');
    expect(codeOf(() => assertBusinessDate('2026-13-01'))).toBe('invalid_date');
    expect(codeOf(() => assertBusinessDate('2026-11-16T10:00:00Z'))).toBe('invalid_date');
    expect(codeOf(() => assertBusinessDate('16/11/2026'))).toBe('invalid_date');
  });
});

describe('adding days to a business date', () => {
  it('#130 TC8: rolls over months and years, counts back, and refuses an invalid date', () => {
    expect(addDaysToBusinessDate('2026-12-05', 1)).toBe('2026-12-06');
    expect(addDaysToBusinessDate('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDaysToBusinessDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToBusinessDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysToBusinessDate('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDaysToBusinessDate('2026-03-01', -4)).toBe('2026-02-25');
    expect(addDaysToBusinessDate('2026-12-05', 0)).toBe('2026-12-05');
    expect(codeOf(() => addDaysToBusinessDate('2026-02-30', 1))).toBe('invalid_date');
  });
});

describe('adding calendar months to a business date', () => {
  it("#1542 TC1 ends on the month's last day when the day does not exist there", () => {
    expect(addMonthsToBusinessDate('2026-08-31', 6)).toBe('2027-02-28');
  });

  it('#1542 TC2 ends on 29 February in a leap year', () => {
    expect(addMonthsToBusinessDate('2027-08-31', 6)).toBe('2028-02-29');
  });

  it('#1729 TC8 ends on 28 February twelve months after 29 February', () => {
    expect(addMonthsToBusinessDate('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('#1542 TC3 keeps the day where it exists, over a year end too', () => {
    expect(addMonthsToBusinessDate('2026-01-15', 1)).toBe('2026-02-15');
    expect(addMonthsToBusinessDate('2026-01-15', 12)).toBe('2027-01-15');
  });

  it('#1542 TC4 crosses the year end to a shorter month', () => {
    expect(addMonthsToBusinessDate('2026-11-30', 3)).toBe('2027-02-28');
  });

  it('#1542 TC5 refuses an instant and an impossible date', () => {
    expect(codeOf(() => addMonthsToBusinessDate('2026-11-16T10:00:00Z', 1))).toBe('invalid_date');
    expect(codeOf(() => addMonthsToBusinessDate('2026-02-30', 1))).toBe('invalid_date');
  });

  it('#1542 TC6 returns the same date for zero months', () => {
    expect(addMonthsToBusinessDate('2026-08-31', 0)).toBe('2026-08-31');
  });

  it('#1542 refuses a negative or part month', () => {
    expect(codeOf(() => addMonthsToBusinessDate('2026-08-31', -1))).toBe('invalid_months');
    expect(codeOf(() => addMonthsToBusinessDate('2026-08-31', 1.5))).toBe('invalid_months');
  });
});

describe('transitions', () => {
  it('allows the ordinary closes with the matching right', () => {
    expect(codeOf(() => assertTransition('open', 'soft_closed', only('soft_close')))).toBeNull();
    expect(codeOf(() => assertTransition('soft_closed', 'open', only('soft_close')))).toBeNull();
    expect(codeOf(() => assertTransition('soft_closed', 'closed', only('close')))).toBeNull();
  });

  it('refuses a transition the caller may not make', () => {
    expect(codeOf(() => assertTransition('open', 'soft_closed', nothing))).toBe(
      'transition_forbidden',
    );
    expect(codeOf(() => assertTransition('soft_closed', 'closed', only('soft_close')))).toBe(
      'transition_forbidden',
    );
  });

  it('refuses shortcuts and a no-op', () => {
    expect(codeOf(() => assertTransition('open', 'closed', everything))).toBe(
      'transition_not_allowed',
    );
    expect(codeOf(() => assertTransition('closed', 'open', everything))).toBe(
      'transition_not_allowed',
    );
    expect(codeOf(() => assertTransition('open', 'open', everything))).toBe(
      'transition_not_allowed',
    );
  });

  it('reopens a closed period only with the right and a reason', () => {
    expect(codeOf(() => assertTransition('closed', 'soft_closed', only('close'), 'x'))).toBe(
      'transition_forbidden',
    );
    expect(codeOf(() => assertTransition('closed', 'soft_closed', only('reopen')))).toBe(
      'reason_required',
    );
    expect(codeOf(() => assertTransition('closed', 'soft_closed', only('reopen'), '  '))).toBe(
      'reason_required',
    );
    expect(
      codeOf(() => assertTransition('closed', 'soft_closed', only('reopen'), 'Late invoice')),
    ).toBeNull();
  });
});

describe('assertPostable', () => {
  it('lets an open period post and refuses a closed one always', () => {
    expect(codeOf(() => assertPostable({ status: 'open' }, { allowSoftClosed: false }))).toBeNull();
    expect(codeOf(() => assertPostable({ status: 'closed' }, { allowSoftClosed: true }))).toBe(
      'period_closed',
    );
  });

  it('lets a soft-closed period post only when the caller allows it', () => {
    expect(
      codeOf(() => assertPostable({ status: 'soft_closed' }, { allowSoftClosed: false })),
    ).toBe('period_soft_closed');
    expect(
      codeOf(() => assertPostable({ status: 'soft_closed' }, { allowSoftClosed: true })),
    ).toBeNull();
  });
});

describe('days between two business dates', () => {
  it.each([
    { to: '2027-01-04', days: 10 },
    { to: '2026-12-25', days: 0 },
    { to: '2026-12-24', days: -1 },
  ])('#1551 counts $days days from 2026-12-25 to $to', ({ to, days }) => {
    expect(daysBetween('2026-12-25', to)).toBe(days);
  });
});
