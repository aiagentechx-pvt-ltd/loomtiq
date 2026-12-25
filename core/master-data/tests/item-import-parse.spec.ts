import ExcelJS from 'exceljs';
import type { ItemDefinitionTopics } from '../index';
import { parseItemImport } from '../application/item-import-parse';

const definitions: ItemDefinitionTopics = {
  attributes: [
    { code: 'attr_text', messageKey: 'pack.s.a', appliesTo: ['item'], valueType: 'text' },
    {
      code: 'attr_weight',
      messageKey: 'pack.s.b',
      appliesTo: ['item', 'variant'],
      valueType: 'decimal',
      unitCode: 'KGM',
    },
    { code: 'attr_flag', messageKey: 'pack.s.c', appliesTo: ['item'], valueType: 'boolean' },
    { code: 'attr_day', messageKey: 'pack.s.d', appliesTo: ['item'], valueType: 'date' },
    { code: 'attr_variant', messageKey: 'pack.s.e', appliesTo: ['variant'], valueType: 'text' },
  ],
  classes: [{ code: 'class_a', messageKey: 'pack.s.f', requiredAttributes: ['attr_text'] }],
};

const csv = { fileFormat: 'csv', decimalSeparator: '.', dateFormat: 'YYYY-MM-DD' };
const xlsx = { ...csv, fileFormat: 'xlsx' };

function parseCsvText(text: string, payload = csv) {
  return parseItemImport(definitions, { payload, fileBytes: new TextEncoder().encode(text) });
}

/** One row with the four columns every row needs, and the columns under test. */
async function parseCells(cells: Record<string, string>, payload = csv) {
  const all = { code: 'A-1', name: 'One', base_unit: 'KG', base_decimals: '2', ...cells };
  const line = (texts: string[]) => texts.map((text) => `"${text}"`).join(',');
  const text = `${line(Object.keys(all))}\n${line(Object.values(all))}\n`;
  const [parsed] = await parseCsvText(text, payload);
  if (!parsed) {
    throw new Error('The file has no row.');
  }
  return parsed;
}

/** A row of a workbook with typed cells, as a spreadsheet program saves it. */
async function parseWorkbookRow([code, weight, day, flag]: readonly unknown[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Items');
  sheet.addRow([
    ...['code', 'name', 'base_unit', 'base_decimals'],
    ...['attribute.attr_weight', 'attribute.attr_day', 'attribute.attr_flag'],
  ]);
  sheet.addRow([code, 'One', 'KG', 2, weight, day, flag]);
  const [parsed] = await parseItemImport(definitions, {
    payload: xlsx,
    fileBytes: new Uint8Array(await workbook.xlsx.writeBuffer()),
  });
  if (!parsed) {
    throw new Error('The workbook has no row.');
  }
  return parsed;
}

describe('rows of an item file', () => {
  it('#1466 TC4 keeps the text of a decimal as the file writes it', async () => {
    const parsed = await parseCells({ 'attribute.attr_weight': '1.250' });

    expect(parsed.refusals).toEqual([]);
    expect(parsed.row?.attributes).toEqual({ attr_weight: '1.250' });
  });

  it.each([
    { text: '1,250', message: 'The number has "," in it, and the file writes decimals with ".".' },
    { text: '1e3', message: '"1e3" is not a number.' },
  ])('#1466 TC4 refuses $text as a decimal, naming its column once', async ({ text, message }) => {
    const parsed = await parseCells({ 'attribute.attr_weight': text });

    expect(parsed.refusals).toEqual([
      { code: 'invalid', field: 'attribute.attr_weight', message, value: text },
    ]);
  });

  it('#1466 TC4 reads numbers and dates as the upload says that the file writes them', async () => {
    const parsed = await parseCells(
      { 'attribute.attr_weight': '1,250', 'attribute.attr_day': '01/02/2027' },
      { ...csv, decimalSeparator: ',', dateFormat: 'DD/MM/YYYY' },
    );

    expect(parsed.refusals).toEqual([]);
    expect(parsed.row?.attributes).toEqual({ attr_weight: '1.250', attr_day: '2027-02-01' });
  });

  it('#1466 TC4 refuses a number with the mark that the upload did not name, and keeps its text', async () => {
    const parsed = await parseCells(
      { 'attribute.attr_weight': '1.250' },
      { ...csv, decimalSeparator: ',' },
    );

    expect(parsed.refusals).toEqual([
      {
        code: 'invalid',
        field: 'attribute.attr_weight',
        message: 'The number has "." in it, and the file writes decimals with ",".',
        value: '1.250',
      },
    ]);
  });

  it('#1466 TC1 reads a cell of spaces as an empty one', async () => {
    const parsed = await parseCells({ 'attribute.attr_weight': ' ', 'attribute.attr_text': ' ' });

    expect(parsed.refusals).toEqual([]);
    expect(parsed.row?.attributes).toEqual({});
  });

  it('#1466 TC4 needs to know how the file writes numbers and dates', async () => {
    const upload = { payload: { fileFormat: 'csv' }, fileBytes: new Uint8Array() };

    await expect(parseItemImport(definitions, upload)).rejects.toMatchObject({
      fields: [{ field: 'decimalSeparator' }, { field: 'dateFormat' }],
    });
  });

  it.each(['2.5', '-1', '7', '1e1', 'two'])(
    '#1466 TC2 refuses %s base decimals',
    async (baseDecimals) => {
      const parsed = await parseCells({ base_decimals: baseDecimals });

      expect(parsed.row).toBeNull();
      expect(parsed.refusals).toEqual([
        {
          code: 'invalid',
          field: 'base_decimals',
          message: 'Base decimals is a whole number from 0 to 6.',
          value: baseDecimals,
        },
      ]);
    },
  );

  it('#1466 TC2 refuses an empty required cell once', async () => {
    const parsed = await parseCells({ name: ' ' });

    expect(parsed.refusals).toEqual([
      {
        code: 'required',
        field: 'name',
        message: 'name is required.',
        value: ' ',
      },
    ]);
  });

  it('#1466 TC2 refuses a class the pack does not list', async () => {
    const parsed = await parseCells({ class: 'class_x' });

    expect(parsed.refusals).toEqual([
      {
        code: 'reference',
        field: 'class',
        message: 'Item class "class_x" is not defined.',
        value: 'class_x',
      },
    ]);
  });

  it('#1466 TC2 refuses a row without an attribute its class requires', async () => {
    const parsed = await parseCells({ class: 'class_a' });

    expect(parsed.refusals).toEqual([
      {
        code: 'required',
        field: 'attribute.attr_text',
        message: 'Class "class_a" requires attribute "attr_text".',
        value: null,
      },
    ]);
  });

  it.each([
    { column: 'attribute.attr_flag', text: 'yes' },
    { column: 'attribute.attr_day', text: '01/02/2027' },
    { column: 'attribute.attr_weight', text: '1.2345678' },
    { column: 'round_mode', text: 'down' },
  ])('#1466 TC2 refuses "$text" in $column', async ({ column, text }) => {
    const parsed = await parseCells({ [column]: text });

    expect(parsed.refusals.map(({ field }) => field)).toEqual([column]);
  });

  it('#1466 TC1 takes true in any letter case, a date, and headers in any letter case', async () => {
    const parsed = await parseCells({
      ' Attribute.ATTR_FLAG ': 'TRUE',
      'attribute.attr_day': '2027-02-01',
    });

    expect(parsed.refusals).toEqual([]);
    expect(parsed.row?.attributes).toEqual({ attr_flag: 'TRUE', attr_day: '2027-02-01' });
  });

  it('#1466 TC2 refuses a repeated code, ignoring case, and names the first row', async () => {
    const parsed = await parseCsvText(
      'code,name,base_unit,base_decimals\nA-1,One,KG,0\nB-1,Two,KG,0\na-1,Three,KG,0\nA-1,Four,KG,0\n',
    );

    const repeated = {
      code: 'duplicate',
      field: 'code',
      message: 'The code is already in row 2 of this file.',
    };
    expect(parsed.map(({ refusals }) => refusals)).toEqual([
      [],
      [],
      [{ ...repeated, value: 'a-1' }],
      [{ ...repeated, value: 'A-1' }],
    ]);
  });

  it('#1466 TC2 refuses a file over the size limit', async () => {
    const upload = { payload: csv, fileBytes: new Uint8Array(2_000_001) };

    await expect(parseItemImport(definitions, upload)).rejects.toMatchObject({
      refusalCode: 'item_file_too_large',
      status: 422,
    });
  });

  it('#1466 TC2 refuses a file that is no spreadsheet and says why', async () => {
    const fileBytes = new TextEncoder().encode('no workbook');

    await expect(parseItemImport(definitions, { payload: xlsx, fileBytes })).rejects.toMatchObject({
      refusalCode: 'item_file_unreadable',
      fields: [{ field: 'file', message: expect.stringContaining('not a readable .xlsx') }],
    });
  }, 30_000);

  it.each([
    { text: 'Red\u0000Paint', reason: 'characters that cannot be read' },
    { text: 'Caf\uFFFD', reason: 'characters that cannot be read' },
    { text: '#N/A', reason: 'formula of this cell failed' },
  ])('#1466 TC2 refuses the damaged name $text once and reads no further', async (damaged) => {
    const parsed = await parseCells({ name: damaged.text });

    expect(parsed.refusals).toEqual([
      {
        code: 'invalid',
        field: 'name',
        message: expect.stringContaining(damaged.reason),
        value: damaged.text,
      },
    ]);
    expect(parsed.cells).not.toHaveProperty('name');
  });

  it('#1466 TC4 reads number, date and yes or no cells of a workbook as exact text', async () => {
    const parsed = await parseWorkbookRow(['A-1', 1.25, new Date('2027-02-01T00:00:00Z'), true]);

    expect(parsed.refusals).toEqual([]);
    expect(parsed.row?.attributes).toEqual({
      attr_weight: '1.25',
      attr_day: '2027-02-01',
      attr_flag: 'true',
    });
  }, 30_000);

  it('#1466 TC4 refuses a number cell with more digits than a spreadsheet keeps', async () => {
    const parsed = await parseWorkbookRow([Number('1234567890123456789'), 1.25, null, null]);

    expect(parsed.refusals).toEqual([
      expect.objectContaining({
        field: 'code',
        message: expect.stringContaining('keeps 15 digits'),
      }),
    ]);
  }, 30_000);

  it('#1466 TC2 refuses a file with more rows than one import takes', async () => {
    const rows = Array.from({ length: 2_001 }, (_, index) => `A-${index},One,KG,0`);

    await expect(
      parseCsvText(['code,name,base_unit,base_decimals', ...rows].join('\n')),
    ).rejects.toMatchObject({
      fields: [{ field: 'file', message: 'The file has more than 2000 rows.' }],
    });
  });

  it('#1467 TC2 refuses an unknown column before it reads a row', async () => {
    await expect(parseCsvText('code,name,colour\n,,red\n')).rejects.toMatchObject({
      refusalCode: 'column_unknown',
    });
  });
});
