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

function parseCsvText(text: string) {
  const fileBytes = new TextEncoder().encode(text);
  return parseItemImport(definitions, { payload: { fileFormat: 'csv' }, fileBytes });
}

/** One row with the four columns every row needs, and the columns under test. */
async function parseCells(cells: Record<string, string>) {
  const all = { code: 'A-1', name: 'One', base_unit: 'KG', base_decimals: '2', ...cells };
  const line = (texts: string[]) => texts.map((text) => `"${text}"`).join(',');
  const [parsed] = await parseCsvText(`${line(Object.keys(all))}\n${line(Object.values(all))}\n`);
  if (!parsed) {
    throw new Error('The file has no row.');
  }
  return parsed;
}

describe('rows of an item file', () => {
  it('#1466 TC4 keeps the text of a decimal as the file writes it', async () => {
    const parsed = await parseCells({ 'attribute.attr_weight': '1.250' });

    expect(parsed.refusals).toEqual([]);
    expect(parsed.row?.attributes).toEqual({ attr_weight: '1.250' });
  });

  it.each(['1,250', '1e3'])(
    '#1466 TC4 refuses %s as a decimal, naming its column',
    async (text) => {
      const parsed = await parseCells({ 'attribute.attr_weight': text });

      expect(parsed.refusals.map(({ column }) => column)).toEqual(['attribute.attr_weight']);
    },
  );

  it.each(['2.5', '-1', '7', '1e1', 'two'])(
    '#1466 TC2 refuses %s base decimals',
    async (baseDecimals) => {
      const parsed = await parseCells({ base_decimals: baseDecimals });

      expect(parsed.row).toBeNull();
      expect(parsed.refusals).toEqual([
        { column: 'base_decimals', message: 'Base decimals is a whole number from 0 to 6.' },
      ]);
    },
  );

  it('#1466 TC2 refuses an empty required cell once', async () => {
    const parsed = await parseCells({ name: ' ' });

    expect(parsed.refusals).toEqual([
      { column: 'name', message: expect.stringContaining('name is required') },
    ]);
  });

  it('#1466 TC2 refuses a class the pack does not list, and an attribute its class misses', async () => {
    const unknown = await parseCells({ class: 'class_x' });
    const incomplete = await parseCells({ class: 'class_a' });

    expect(unknown.refusals).toEqual([
      { column: 'class', message: 'Item class "class_x" is not defined.' },
    ]);
    expect(incomplete.refusals).toEqual([
      { column: 'attribute.attr_text', message: 'Class "class_a" requires attribute "attr_text".' },
    ]);
  });

  it.each([
    { column: 'attribute.attr_flag', text: 'yes' },
    { column: 'attribute.attr_day', text: '01/02/2027' },
    { column: 'attribute.attr_weight', text: '1.2345678' },
    { column: 'round_mode', text: 'down' },
  ])('#1466 TC2 refuses "$text" in $column', async ({ column, text }) => {
    const parsed = await parseCells({ [column]: text });

    expect(parsed.refusals.map((refusal) => refusal.column)).toEqual([column]);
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

    expect(parsed.map(({ refusals }) => refusals)).toEqual([
      [],
      [],
      [{ column: 'code', message: 'The code is already in row 2 of this file.' }],
      [{ column: 'code', message: 'The code is already in row 2 of this file.' }],
    ]);
  });

  it('#1466 TC2 refuses a file over the size limit and one that is no spreadsheet', async () => {
    const tooLarge = { payload: { fileFormat: 'csv' }, fileBytes: new Uint8Array(2_000_001) };
    const noWorkbook = {
      payload: { fileFormat: 'xlsx' },
      fileBytes: new TextEncoder().encode('no workbook'),
    };

    await expect(parseItemImport(definitions, tooLarge)).rejects.toMatchObject({
      refusalCode: 'item_file_too_large',
      status: 422,
    });
    await expect(parseItemImport(definitions, noWorkbook)).rejects.toMatchObject({
      refusalCode: 'item_file_unreadable',
    });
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
