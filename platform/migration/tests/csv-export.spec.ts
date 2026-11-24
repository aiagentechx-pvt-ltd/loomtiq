import fc from 'fast-check';
import { z } from 'zod';
import {
  csvCell,
  dryRunReportCsv,
  isFormulaLike,
  neutralizeFormula,
  parseCsv,
  toCsv,
  validateImport,
  type CsvValue,
} from '../src';

describe('neutralizeFormula', () => {
  it.each([
    ['-5', '-5'],
    ['-12.50', '-12.50'],
    ['+3%', '+3%'],
    ['+91 80 4058', '+91 80 4058'],
    ['- Large boxes', '- Large boxes'],
    ['Main Branch', 'Main Branch'],
    ['=1+1', "'=1+1"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['+A1', "'+A1"],
    ['-2+3*cmd|x', "'-2+3*cmd|x"],
    ['\t=1', "'\t=1"],
    ['\rtext', "'\rtext"],
    ['​=1', "'​=1"],
    ['＝SUM(A1)', "'＝SUM(A1)"],
    ["-cmd|' /C calc'!A0", "'-cmd|' /C calc'!A0"],
  ])('%j becomes %j', (input, output) => {
    expect(isFormulaLike(input)).toBe(output !== input);
    expect(neutralizeFormula(input)).toBe(output);
    expect(neutralizeFormula(neutralizeFormula(input))).toBe(output);
  });

  it('does not trim the value it writes', () => {
    expect(neutralizeFormula(' =1+1')).toBe("' =1+1");
    expect(neutralizeFormula('-12.50 ')).toBe('-12.50 ');
  });
});

describe('csvCell and toCsv', () => {
  it('writes numbers and booleans unchanged and blanks for null', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(0.5)).toBe('0.5');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('quotes the delimiter, quotes and line breaks after neutralizing', () => {
    expect(csvCell('Cotton yarn, coarse')).toBe('"Cotton yarn, coarse"');
    expect(csvCell('Widget "live" pack')).toBe('"Widget ""live"" pack"');
    expect(csvCell('Starter\nfeed')).toBe('"Starter\nfeed"');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a;b', ';')).toBe('"a;b"');
    expect(csvCell('a,b', ';')).toBe('a,b');
    expect(csvCell('\t=1', '\t')).toBe(`"'\t=1"`);
  });

  it('neutralizes header labels too and ends every line', () => {
    expect(toCsv(['=Code', 'Name'], [['G-01', 'Main warehouse']])).toBe("'=Code,Name\r\nG-01,Main warehouse\r\n");
    expect(toCsv(undefined, [[1, 'a']], { lineEnding: '\n', byteOrderMark: true })).toBe('﻿1,a\n');
  });

  it('refuses a delimiter that would break the file', () => {
    for (const delimiter of ['', ',,', '"', "'", '\n', '\r']) {
      expect(() => toCsv(['a'], [], { delimiter })).toThrow(/delimiter/);
    }
  });
});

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

/** Invisible prefixes a spreadsheet skips before reading a formula. */
const INVISIBLE = fc.constantFrom('', ' ', ' ', '​', '‍', '⁠', '﻿', '  ‌');
const TRIGGER = fc.constantFrom('=', '@', '＝', '＠');
const cellText = fc.oneof(
  fc.string(),
  fc
    .tuple(INVISIBLE, fc.constantFrom('=', '@', '＝', '＠', '\t', '\r'), fc.string())
    .map(([a, b, c]) => a + b + c),
  fc.tuple(INVISIBLE, fc.constantFrom('+', '-', '＋', '－'), fc.string()).map(([a, b, c]) => a + b + c),
);

describe('formula rule (properties)', () => {
  it('always neutralizes = or @ after invisible characters, and a leading tab or CR', () => {
    fc.assert(
      fc.property(INVISIBLE, TRIGGER, fc.string(), (prefix, trigger, rest) => {
        const value = prefix + trigger + rest;
        expect(neutralizeFormula(value)).toBe(`'${value}`);
      }),
    );
    fc.assert(
      fc.property(fc.constantFrom('\t', '\r'), fc.string(), (first, rest) => {
        expect(neutralizeFormula(first + rest)).toBe(`'${first}${rest}`);
      }),
    );
  });

  it('output is never formula-like, is idempotent, and adds at most one quote', () => {
    fc.assert(
      fc.property(cellText, (value) => {
        const once = neutralizeFormula(value);
        expect(isFormulaLike(once)).toBe(false);
        expect(neutralizeFormula(once)).toBe(once);
        expect(once === value || once === `'${value}`).toBe(true);
      }),
    );
  });

  it('leaves plain signed numbers alone', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('+', '-'),
        fc.constantFrom('', '$', '€', '£'),
        fc.nat(1_000_000),
        fc.option(fc.nat(99), { nil: undefined }),
        fc.boolean(),
        (sign, currency, whole, fraction, percent) => {
          const value = `${sign}${currency}${whole}${fraction === undefined ? '' : `.${fraction}`}${percent ? '%' : ''}`;
          expect(neutralizeFormula(value)).toBe(value);
        },
      ),
    );
  });

  it('numbers and booleans are written exactly as String() gives them', () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.integer(), fc.boolean()), (value) => {
        expect(csvCell(value)).toBe(String(value));
      }),
    );
  });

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
