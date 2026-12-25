import fc from 'fast-check';
import { z } from 'zod';
import { isFormulaLike, neutralizeFormula, toCsv, type CsvValue } from '@loomtiq/csv';
import { dryRunReportCsv, parseCsv, validateImport } from '../src';

describe('dryRunReportCsv', () => {
  it('writes one line per issue and neutralizes source values echoed in messages', async () => {
    const table = parseCsv('Code,Name\n=1+1,Nylon yarn\nB-02,\n');
    const { report } = await validateImport({
      tenantId: 'demo-textiles',
      table,
      mapping: {
        sourceSystem: 'legacy',
        entity: 'item',
        columns: [
          { source: 'Code', target: 'code' },
          { source: 'Name', target: 'name' },
        ],
      },
      fields: [
        { name: 'code', type: 'text', required: true },
        { name: 'name', type: 'text', required: true },
      ],
      fileSpec: { dateFormat: 'YYYY-MM-DD', decimalSeparator: '.' },
      validation: { schema: z.object({ code: z.string().regex(/^[A-Z]-\d+$/), name: z.string() }) },
    });
    expect(report.invalidRows).toBe(2);
    const csv = dryRunReportCsv(report);
    const parsed = parseCsv(csv);
    expect(parsed.headers).toEqual(['Row', 'Field', 'Source column', 'Code', 'Message']);
    expect(parsed.rows.map((r) => r.cells[0])).toEqual(['2', '3']);
    for (const row of parsed.rows) {
      for (const cell of row.cells) expect(isFormulaLike(String(cell ?? ''))).toBe(false);
    }
    expect(dryRunReportCsv(report, { labels: { row: 'Line' }, delimiter: ';' }).startsWith('Line;Field;')).toBe(true);
  });
});

/** Text of any kind, with some cells a spreadsheet would run. Every form is tested in `@loomtiq/csv`. */
const cellText = fc.oneof(fc.string(), fc.constantFrom('=1+1', '\u200B=1', '\t=1', '+A1', '-5'));

describe('csv files read back', () => {
  it('round-trips through the package CSV reader as the neutralized values', () => {
    const value: fc.Arbitrary<CsvValue> = fc.oneof(cellText, fc.integer(), fc.boolean(), fc.constant(null));
    fc.assert(
      fc.property(
        fc.constantFrom(',', ';', '\t', '|'),
        fc.array(fc.tuple(value, value, value), { minLength: 1, maxLength: 8 }),
        (delimiter, rows) => {
          const csv = toCsv(['A', 'B', 'C'], rows, { delimiter });
          const parsed = parseCsv(csv, { delimiter });
          expect(parsed.rows.map((r) => r.cells)).toEqual(
            rows.map((row) =>
              row.map((cell) =>
                cell === null ? '' : typeof cell === 'string' ? neutralizeFormula(cell) : String(cell),
              ),
            ),
          );
        },
      ),
    );
  });
});
