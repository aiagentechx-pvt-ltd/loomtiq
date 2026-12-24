import ExcelJS from 'exceljs';
import { applyMapping, createXlsxParser, ImportParseError, parseCsv, type TargetField } from '../src';
import { fixture, isoSpec } from './helpers';

describe('parseCsv', () => {
  it('reads quotes, doubled quotes and embedded newlines', () => {
    const t = parseCsv(fixture('items.csv'));
    expect(t.headers[1]).toBe('Item Name');
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0]?.cells[1]).toBe('Cotton yarn, coarse (carton of 30)');
    expect(t.rows[1]?.cells[1]).toBe('Polyester yarn\n50 kg bag');
    expect(t.rows[2]?.cells[1]).toBe('Widget "live" pack');
    expect(t.rows.map((r) => r.rowNumber)).toEqual([2, 3, 4]);
  });

  it('strips a byte-order mark from bytes and text', () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Code,Name\nA,B\n')]);
    expect(parseCsv(bytes).headers).toEqual(['Code', 'Name']);
    expect(parseCsv('﻿Code,Name\nA,B').headers[0]).toBe('Code');
  });

  it('honours a declared delimiter, CRLF and blank lines', () => {
    const t = parseCsv(fixture('warehouses-semicolon.csv'), { delimiter: ';' });
    expect(t.headers).toEqual(['Code', 'Name', 'Capacity', 'Opened']);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]?.cells[2]).toBe('1.250,5');
    expect(parseCsv(fixture('suppliers.tsv'), { delimiter: '\t' }).rows[1]?.cells[1]).toBe('Sunrise Packaging');
  });

  it('pads short rows and keeps row numbers across blank lines', () => {
    const t = parseCsv('A,B,C\n1,2\n\n4,5,6');
    expect(t.rows[0]?.cells).toEqual(['1', '2', null]);
    expect(t.rows[1]?.rowNumber).toBe(4);
  });

  it('rejects broken files', () => {
    expect(() => parseCsv('A,B\n"open,1')).toThrow(ImportParseError);
    expect(() => parseCsv('A,B\n"x"y,1')).toThrow(/closing quote/);
    expect(() => parseCsv('A,A\n1,2')).toThrow(/more than once/);
    expect(() => parseCsv('A,B\n1,2,3')).toThrow(/more values/);
    expect(() => parseCsv('')).toThrow(/empty/);
    expect(() => parseCsv('A', { delimiter: '"' })).toThrow(/delimiter/);
  });
});

describe('createXlsxParser', () => {
  it('reads strings, numbers and dates from the first sheet', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Items');
    ws.addRow(['Item Code', 'Opened', 'Qty']);
    ws.addRow(['YARN-C', new Date(Date.UTC(2025, 3, 1)), 12.5]);
    ws.addRow([]);
    ws.addRow(['YARN-P', 'text date', { formula: 'A1', result: 7 }]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const t = await createXlsxParser().parse(bytes);
    expect(t.headers).toEqual(['Item Code', 'Opened', 'Qty']);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]?.cells[1]).toEqual(new Date(Date.UTC(2025, 3, 1)));
    expect(t.rows[0]?.cells[2]).toBe(12.5);
    expect(t.rows[1]?.cells[2]).toBe(7);
    expect(t.rows[1]?.rowNumber).toBe(4);
  });

  /** Writes one row under the headers A, B and C, and reads the workbook back. */
  async function parseSheetWithRow(values: ExcelJS.CellValue[], prepare?: (sheet: ExcelJS.Worksheet) => void) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Items');
    sheet.addRow(['A', 'B', 'C']);
    sheet.addRow(values);
    prepare?.(sheet);
    return createXlsxParser().parse(new Uint8Array(await workbook.xlsx.writeBuffer()));
  }

  it('#1301 TC1 reads a formula that gives 0 as the number 0', async () => {
    const table = await parseSheetWithRow([{ formula: 'B1-B1', result: 0 }, 'Yarn']);
    expect(table.rows[0]?.cells).toEqual([0, 'Yarn', null]);
  });

  it('#1301 TC1 reads 0 in a cell that shares the formula of another', async () => {
    const table = await parseSheetWithRow([{ formula: 'C2-C2', result: 0 }, { sharedFormula: 'A2', result: 0 }, 'Yarn']);
    expect(table.rows[0]?.cells).toEqual([0, 0, 'Yarn']);
  });

  it('#1301 TC1 reads 0 in every cell of a merged formula', async () => {
    const table = await parseSheetWithRow([{ formula: 'B1-B1', result: 0 }, null, 'Yarn'], (sheet) =>
      sheet.mergeCells('A2:B2'),
    );
    expect(table.rows[0]?.cells).toEqual([0, 0, 'Yarn']);
  });

  it('#1301 TC1 reads 0 in a formula cell that also has a link', async () => {
    // exceljs cannot write a formula and a link on one cell, so this workbook is a fixture.
    // Its row 2 holds a formula giving 0 with a link in A, the text Yarn in B and the number 5 in C.
    const table = await createXlsxParser().parse(fixture('linked-formula.xlsx'));
    expect(table.rows[0]?.cells).toEqual([0, 'Yarn', 5]);
  });

  it('#1301 TC2 reads a formula that gives an empty text, or was saved without a result, as blank', async () => {
    const table = await parseSheetWithRow([{ formula: 'IF(C2="","",C2)', result: '' }, { formula: 'C2' }, 'Yarn']);
    expect(table.rows[0]?.cells).toEqual([null, null, 'Yarn']);
  });

  it('#1301 TC2 reports a required field whose formula gives an empty text', async () => {
    const table = await parseSheetWithRow([{ formula: 'IF(B2="","",B2)', result: '' }, 'Yarn']);
    const [row] = applyMapping(
      table,
      { sourceSystem: 'sheet', entity: 'item', columns: [{ source: 'A', target: 'code' }] },
      [{ name: 'code', type: 'text', required: true }],
      isoSpec,
    );
    expect(row?.issues).toMatchObject([{ field: 'code', code: 'required' }]);
  });

  it('#1301 TC2 skips a row whose formulas all give an empty text', async () => {
    const blank = { formula: 'IF(D2="","",D2)', result: '' };
    expect((await parseSheetWithRow([blank, blank, blank])).rows).toEqual([]);
  });

  it('#1301 TC2 leaves out a last column whose header formula gives an empty text', async () => {
    const table = await parseSheetWithRow(['YARN-C', 'Yarn'], (sheet) => {
      sheet.getCell('C1').value = { formula: 'IF(D1="","",D1)', result: '' };
    });
    expect(table.headers).toEqual(['A', 'B']);
  });

  it.each([
    ['false', false, false],
    ['a number', 7.5, 7.5],
    ['a text', 'YARN-C', 'YARN-C'],
    ['a date', new Date(Date.UTC(2025, 3, 1)), new Date(Date.UTC(2025, 3, 1))],
    ['an error', { error: '#DIV/0!' as const }, '#DIV/0!'],
  ])('#1301 TC3 reads a formula that gives %s as that value', async (_kind, result, expected) => {
    const table = await parseSheetWithRow([{ formula: 'B2', result }, 'Yarn'], (sheet) => {
      if (result instanceof Date) sheet.getCell('A2').numFmt = 'yyyy-mm-dd';
    });
    expect(table.rows[0]?.cells[0]).toEqual(expected);
  });

  it('#1301 TC3 reads the text of a link whose words are formatted', async () => {
    const richText = [{ text: 'YARN' }, { font: { bold: true }, text: '-C' }];
    // The types of exceljs allow only a plain text here, but it reads and writes both.
    const link = {
      text: { richText },
      hyperlink: 'https://example.com',
    } as unknown as ExcelJS.CellHyperlinkValue;
    const table = await parseSheetWithRow([link]);
    expect(table.rows[0]?.cells[0]).toBe('YARN-C');
  });

  const zeroCells: { kind: string; value: ExcelJS.CellValue }[] = [
    { kind: 'the number 0', value: 0 },
    { kind: 'a formula that gives 0', value: { formula: 'C2', result: 0 } },
    { kind: 'a formula that gives false', value: { formula: 'FALSE()', result: false } },
  ];

  it.each(zeroCells)('#1305 TC1 refuses $kind in a cell with a date format', async ({ value }) => {
    const table = await parseSheetWithRow([value, 'Yarn'], (sheet) => {
      sheet.getCell('A2').numFmt = 'yyyy-mm-dd';
    });
    const [row] = applyMapping(
      table,
      { sourceSystem: 'sheet', entity: 'item', columns: [{ source: 'A', target: 'openedOn' }] },
      [{ name: 'openedOn', type: 'date' }],
      isoSpec,
    );
    expect(row?.issues).toMatchObject([{ field: 'openedOn', code: 'invalid' }]);
    expect(row?.issues[0]?.message).toContain('not a valid date');
    expect(row?.values).toEqual({});
  });

  // exceljs cannot write these settings, so the workbooks are fixtures with 1 Apr 2025 in A2.
  it.each([
    { setting: 'date1904="false"', file: 'date-system-1900-false.xlsx' },
    { setting: 'date1904="0"', file: 'date-system-1900-zero.xlsx' },
    { setting: 'date1904 = "true"', file: 'date-system-1904-spaced.xlsx' },
  ])('#1321 TC2 reads a date as shown in a workbook with $setting', async ({ file }) => {
    const table = await createXlsxParser().parse(fixture(file));
    expect(table.rows[0]?.cells[0]).toEqual(new Date(Date.UTC(2025, 3, 1)));
  });

  describe('in a workbook with the 1904 date system', () => {
    /** Maps a row whose cell A2 has a date format to one field of the given type. */
    async function mapRowWithDateCell(value: ExcelJS.CellValue, type: TargetField['type'] = 'date') {
      const table = await parseSheetWithRow([value, 'Yarn'], (sheet) => {
        sheet.workbook.properties.date1904 = true;
        sheet.getCell('A2').numFmt = 'yyyy-mm-dd';
      });
      const [row] = applyMapping(
        table,
        { sourceSystem: 'sheet', entity: 'item', columns: [{ source: 'A', target: 'openedOn' }] },
        [{ name: 'openedOn', type }],
        isoSpec,
      );
      return row;
    }

    it.each([...zeroCells, { kind: 'a formula that gives less than 0', value: { formula: 'C2-1', result: -1 } }])('#1316 TC1 refuses $kind in a cell with a date format', async ({ value }) => {
      const row = await mapRowWithDateCell(value);
      expect(row?.issues).toMatchObject([{ field: 'openedOn', code: 'invalid' }]);
      expect(row?.issues[0]?.message).toContain('not a valid date');
      expect(row?.values).toEqual({});
    });

    it.each(['text', 'decimal'] as const)('#1316 TC1 does not take the 0 for a value of a %s field', async (type) => {
      const row = await mapRowWithDateCell(0, type);
      expect(row?.issues).toMatchObject([{ field: 'openedOn', code: 'invalid' }]);
    });

    it('#1316 TC2 reads a real date', async () => {
      const row = await mapRowWithDateCell(new Date(Date.UTC(2025, 3, 1)));
      expect(row).toMatchObject({ values: { openedOn: '2025-04-01' }, issues: [] });
    });

    it('#1321 TC1 reads the dates of a workbook that LibreOffice saved', async () => {
      // LibreOffice writes the setting as date1904="true". Row 2 holds 1 Apr 2025 in A, and in B a
      // formula giving 0 with a date format.
      const table = await createXlsxParser().parse(fixture('date-system-1904-true.xlsx'));
      const [row] = applyMapping(
        table,
        {
          sourceSystem: 'sheet',
          entity: 'item',
          columns: [
            { source: 'A', target: 'openedOn' },
            { source: 'B', target: 'closedOn' },
          ],
        },
        [
          { name: 'openedOn', type: 'date' },
          { name: 'closedOn', type: 'date' },
        ],
        isoSpec,
      );
      expect(row?.values).toEqual({ openedOn: '2025-04-01' });
      expect(row?.issues).toMatchObject([{ field: 'closedOn', code: 'invalid' }]);
    });
  });

  it('rejects a file that is not a workbook and a missing sheet', async () => {
    await expect(createXlsxParser().parse(Buffer.from('not a zip'))).rejects.toThrow(ImportParseError);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Items').addRow(['A']);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    await expect(createXlsxParser().parse(bytes, { sheet: 'Nope' })).rejects.toThrow(/not found/);
  });
});
