import { translate } from '@loomtiq/ui/shell';
import { executiveCsv, type ExportRow, type FiguresOnPage } from './executive-export';

const NARROW_SPACE = '\u2009';
const FULL_WIDTH_EQUALS = '\uFF1D';

function csvOf(figures: FiguresOnPage, periodName?: string): string {
  return executiveCsv(translate, {
    branchName: 'Main warehouse',
    periodName,
    businessDate: '2026-12-24',
    figures,
  });
}

const linesOf = (figures: FiguresOnPage) => csvOf(figures).split('\r\n').slice(4, -1);
const decisionNamed = (measure: string): FiguresOnPage => ({
  decisions: { kind: 'ready', rows: [{ measure, value: '31', unit: 'h' }] },
});

describe('executive export file', () => {
  it('#1285 TC1 says what it covers, then gives each figure with its unit', () => {
    const sameDay: ExportRow = {
      measure: 'Receipts confirmed same day',
      value: '78.0',
      unit: '%',
      previous: '72.0',
    };

    const csv = csvOf({ sameDay: { kind: 'ready', rows: [sameDay] } }, 'Last 30 days');

    expect(csv).toBe(
      [
        '\uFEFFBranch,Main warehouse',
        'Period,Last 30 days',
        'Business date,2026-12-24',
        '',
        'Section,Measure,Value,Unit,Previous period',
        'Key measures,Receipts confirmed same day,78.0,%,72.0',
        '',
      ].join('\r\n'),
    );
  });

  it('#1285 TC1 keeps the order of the page, whichever card loaded first', () => {
    const figures: FiguresOnPage = {
      stockByState: { kind: 'ready', rows: [{ measure: 'Blocked', value: '-3.75', unit: 'MTR' }] },
      stockOnHold: { kind: 'ready', rows: [{ measure: 'Stock on hold', value: '', unit: '%' }] },
    };

    expect(linesOf(figures)).toEqual([
      'Key measures,Stock on hold,,%,',
      'Store stock by state,Blocked,-3.75,MTR,',
    ]);
  });

  it.each([
    { name: '=1+1', cell: "'=1+1" },
    { name: '+1+1', cell: "'+1+1" },
    { name: '-1+1', cell: "'-1+1" },
    { name: '@SUM(A1)', cell: "'@SUM(A1)" },
    { name: `${NARROW_SPACE}=1+1`, cell: `'${NARROW_SPACE}=1+1` },
    { name: `${FULL_WIDTH_EQUALS}1+1`, cell: `'${FULL_WIDTH_EQUALS}1+1` },
    { name: 'Twill, blue', cell: '"Twill, blue"' },
    { name: 'Twill "blue"', cell: '"Twill ""blue"""' },
    { name: 'Twill\nblue', cell: '"Twill\nblue"' },
    { name: '=1,1', cell: '"\'=1,1"' },
  ])('#1285 TC2 writes $name as text in one cell', ({ name, cell }) => {
    expect(linesOf(decisionNamed(name))).toEqual([`Needs a decision,${cell},31,h,`]);
  });

  it('#1285 TC3 names a figure that did not load, without a value', () => {
    expect(linesOf({ dockToStock: { kind: 'failed' } })).toEqual([
      'Key measures,Dock-to-stock (median),Did not load',
    ]);
  });
});
