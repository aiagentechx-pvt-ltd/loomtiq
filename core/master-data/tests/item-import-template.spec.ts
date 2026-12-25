import { createXlsxParser, writeXlsx } from '@loomtiq/migration';
import type { ItemDefinitionTopics } from '../index';
import { assertImportHeaders } from '../application/import-headers';
import { buildItemImportTemplate } from '../application/item-import-template';

const FIXED = ['code', 'name', 'base_unit', 'base_decimals', 'round_mode', 'class'];
const noAttributes: ItemDefinitionTopics = { attributes: [], classes: [] };
const definitions: ItemDefinitionTopics = {
  attributes: [
    { code: 'attr_b', messageKey: 'pack.s.b', appliesTo: ['item', 'variant'], valueType: 'text' },
    { code: 'attr_v', messageKey: 'pack.s.v', appliesTo: ['variant'], valueType: 'text' },
    { code: 'attr_a', messageKey: 'pack.s.a', appliesTo: ['item'], valueType: 'text' },
  ],
  classes: [],
};

async function templateHeaders(topics: ItemDefinitionTopics): Promise<string[]> {
  const template = await buildItemImportTemplate(topics);
  return (await createXlsxParser().parse(template.body)).headers;
}

describe('item import template and headers', () => {
  // The workbook library loads on first use, and a cold load is slow on a busy machine. Load it
  // here, under the hook's timeout, so no test's own timeout carries it.
  beforeAll(async () => {
    await writeXlsx([{ name: 'Warm-up', headers: ['code'], rows: [] }]);
  });

  it("#1467 TC1 has the fixed columns and then the pack's item attributes in its order", async () => {
    expect(await templateHeaders(definitions)).toEqual([
      ...FIXED,
      'attribute.attr_b',
      'attribute.attr_a',
    ]);
  });

  it('#1467 TC4 has the fixed columns only when the pack has no item attribute', async () => {
    expect(await templateHeaders(noAttributes)).toEqual(FIXED);
  });

  it('#1467 TC2 refuses every unknown column by name', () => {
    expect(() => {
      assertImportHeaders(definitions, [...FIXED, 'colour', 'attribute.attr_v']);
    }).toThrow(
      expect.objectContaining({
        refusalCode: 'column_unknown',
        fields: [
          expect.objectContaining({ field: 'colour' }),
          expect.objectContaining({ field: 'attribute.attr_v' }),
        ],
      }),
    );
  });

  it('#1467 TC2 refuses a file without a required header, naming it', () => {
    expect(() => {
      assertImportHeaders(definitions, ['code', 'name', 'base_decimals']);
    }).toThrow(
      expect.objectContaining({
        refusalCode: 'column_missing',
        fields: [expect.objectContaining({ field: 'base_unit' })],
      }),
    );
  });

  it('#1467 TC3 reads headers ignoring letter case and spaces around them', () => {
    expect(() => {
      assertImportHeaders(definitions, [' Code', 'NAME', 'base_unit ', 'Base_Decimals']);
    }).not.toThrow();
  });

  it('#1467 TC3 refuses two headers for one column and names both', () => {
    expect(() => {
      assertImportHeaders(definitions, [...FIXED, 'CODE']);
    }).toThrow(
      expect.objectContaining({
        fields: [
          {
            field: 'file',
            message: 'The file has the same column more than once: "code", "CODE". Keep one.',
          },
        ],
      }),
    );
  });
});
