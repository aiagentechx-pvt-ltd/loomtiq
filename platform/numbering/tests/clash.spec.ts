import { canPrintSameNumber, type SeriesTemplate } from '../src/domain/clash';

const KNITS = 'company-knits';
const WOVENS = 'company-wovens';

function series(template: string, overrides: Partial<SeriesTemplate> = {}): SeriesTemplate {
  return {
    companyId: KNITS,
    branchId: null,
    fiscalYearLabel: null,
    prefix: 'MR',
    template,
    ...overrides,
  };
}

function clash(one: SeriesTemplate, other: SeriesTemplate): boolean {
  const answer = canPrintSameNumber(one, other);
  expect(canPrintSameNumber(other, one)).toBe(answer);
  return answer;
}

describe('series that can print the same number', () => {
  it('#370 TC1 clash when two companies use one prefix and no company or branch', () => {
    const wovens = { companyId: WOVENS };
    expect(clash(series('{prefix}-{seq:5}'), series('{prefix}-{seq:5}', wovens))).toBe(true);
    expect(clash(series('{prefix}-{seq:5}'), series('MR-{seq:5}', wovens))).toBe(true);
    expect(clash(series('{prefix}-{seq:5}'), series('{prefix}-{seq:6}', wovens))).toBe(true);
  });

  it('#370 TC1 are kept apart by their fixed text', () => {
    const wovens = { companyId: WOVENS };
    const knits = series('{prefix}-{seq:5}');
    expect(clash(knits, series('{prefix}-{seq:5}', { ...wovens, prefix: 'MB' }))).toBe(false);
    expect(clash(knits, series('{prefix}-W-{seq:5}', wovens))).toBe(false);
    expect(clash(knits, series('{prefix}-{seq:5}/W', wovens))).toBe(false);
  });

  it('#370 TC1 clash when their fixed text differs only by digits next to the sequence', () => {
    const wovens = { companyId: WOVENS };
    expect(clash(series('MR{seq}'), series('MR1{seq}', wovens))).toBe(true);
    expect(clash(series('MR{seq}'), series('MR{seq}0', wovens))).toBe(true);
    expect(clash(series('MR{seq}'), series('MR1-{seq}', wovens))).toBe(false);
  });

  it('#370 TC1 are kept apart when both print the company', () => {
    const wovens = { companyId: WOVENS };
    const template = '{prefix}/{company}/{seq}';
    expect(clash(series(template), series(template, wovens))).toBe(false);
  });

  it('#370 TC1 are kept apart when only one prints the company between separators', () => {
    const wovens = { companyId: WOVENS };
    expect(clash(series('{prefix}/{company}/{seq}'), series('{prefix}/{seq}', wovens))).toBe(false);
  });

  it('#370 TC1 are kept apart when both print the branch and number different branches', () => {
    const template = '{prefix}/{branch}/{seq}';
    const main = series(template, { branchId: 'branch-main' });
    expect(clash(main, series(template, { branchId: 'branch-north' }))).toBe(false);
    expect(clash(series(template), series(template, { companyId: WOVENS }))).toBe(false);
  });

  it('#370 TC1 clash when a company-wide series prints the branch of a branch series', () => {
    const template = '{prefix}/{branch}/{seq}';
    expect(clash(series(template), series(template, { branchId: 'branch-main' }))).toBe(true);
  });

  it('#370 TC4 are kept apart by the year inside one company, not across companies', () => {
    const template = 'GRN{fy:yy}/{seq}';
    const thisYear = series(template, { fiscalYearLabel: 'FY27' });
    expect(clash(thisYear, series(template, { fiscalYearLabel: 'FY28' }))).toBe(false);
    expect(
      clash(thisYear, series(template, { companyId: WOVENS, fiscalYearLabel: '2026-27' })),
    ).toBe(true);
  });

  it('#370 TC1 clash when one types a year that the other prints', () => {
    const yearly = series('GRN{fy:yy}-{seq:5}', { fiscalYearLabel: 'FY27' });
    expect(clash(yearly, series('GRN27-{seq:5}'))).toBe(true);
    expect(clash(yearly, series('GRNXX-{seq:5}'))).toBe(false);
    const yearLast = series('{seq}/{fy:yy}', { fiscalYearLabel: 'FY27' });
    expect(clash(yearLast, series('{seq}/27'))).toBe(true);
    const typedCentury = series('GRN20{fy:yy}-{seq}', { companyId: WOVENS });
    expect(clash(series('GRN{fy:yyyy}-{seq}'), typedCentury)).toBe(true);
  });

  it('#370 TC2 clash when a yearly number can run on from a plain one', () => {
    const yearly = series('GRN{fy:yy}{seq}', { fiscalYearLabel: 'FY27' });
    expect(clash(yearly, series('GRN{seq}'))).toBe(true);
    expect(clash(yearly, series('GRN-{seq}'))).toBe(false);
  });
});
