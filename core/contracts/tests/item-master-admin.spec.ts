import {
  commitItemImportSchema,
  itemDefinitionsSchema,
  itemImportCommitUploadSchema,
  itemImportPreviewSchema,
  itemImportRowSchema,
  itemListPageSchema,
  itemListQuerySchema,
  itemListRowSchema,
} from '../src/item-master-admin';

const id = '0199b2a0-7c31-7abc-8def-000000000010';

const attribute = {
  code: 'attr_a',
  valueType: 'decimal',
  value: '1.250',
  unit: 'KGM',
  from: 'item',
};

const listRow = {
  id,
  code: 'ITEM-1',
  name: 'Item one',
  baseUnitId: id,
  itemClass: 'class_a',
  active: true,
  version: 1,
  attributes: [attribute],
  missingAttributes: [],
};

const importRow = {
  code: 'ITEM-1',
  name: 'Item one',
  baseUnitCode: 'KGM',
  baseDecimals: 3,
  roundMode: 'half-up',
  itemClass: 'class_a',
  attributes: { attr_a: '1.250' },
};

function fieldOf(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues[0]?.path[0];
}

describe('item administration contract', () => {
  it('#1452 TC1 lists the active items, 50 to a page, when the query is empty', () => {
    expect(itemListQuerySchema.parse({})).toEqual({ status: 'active', pageSize: 50 });
  });

  it('#1452 TC1 reads a query as it arrives in an address', () => {
    expect(
      itemListQuerySchema.parse({
        search: ' ab ',
        status: 'all',
        itemClass: 'class_a',
        incomplete: 'true',
        afterCode: 'ITEM-1',
        pageSize: '200',
      }),
    ).toEqual({
      search: 'ab',
      status: 'all',
      itemClass: 'class_a',
      incomplete: true,
      afterCode: 'ITEM-1',
      pageSize: 200,
    });
    expect(itemListQuerySchema.parse({ incomplete: 'false' }).incomplete).toBe(false);
  });

  it.each([
    ['a page of 500', { pageSize: 500 }, 'pageSize'],
    ['an unknown status', { status: 'deleted' }, 'status'],
    ['a NUL character in the search', { search: 'a\u0000b' }, 'search'],
  ])('#1452 TC1 refuses %s and names the field', (_name, query, field) => {
    expect(fieldOf(itemListQuerySchema.safeParse(query))).toBe(field);
  });

  it.each([[[]], [['attr_a', 'attr_b']]])(
    '#1452 TC2 reads a list row that misses %j',
    (missingAttributes) => {
      const row = { ...listRow, missingAttributes };

      expect(itemListRowSchema.parse(row)).toEqual(row);
    },
  );

  it('#1452 TC2 reads a page with its counts and the code the next page starts after', () => {
    const page = { rows: [listRow], nextAfterCode: 'ITEM-1', counts: { active: 1, inactive: 0 } };

    expect(itemListPageSchema.parse(page)).toEqual(page);
  });

  it('#1452 TC3 reads classes and attributes with their words', () => {
    const definitions = {
      classes: [{ code: 'class_a', label: 'Class A', required: ['attr_a'] }],
      attributes: [
        {
          code: 'attr_a',
          label: 'Attribute A',
          appliesTo: ['item', 'variant'],
          valueType: 'enumerated',
          unit: null,
          allowedValues: [
            { value: 'v1', label: 'Value 1' },
            { value: 'v2', label: 'Value 2' },
          ],
        },
        {
          code: 'attr_b',
          label: 'Attribute B',
          appliesTo: ['item'],
          valueType: 'decimal',
          unit: 'kg',
          allowedValues: [],
        },
      ],
    };

    expect(itemDefinitionsSchema.parse(definitions)).toEqual(definitions);
  });

  it('#1452 TC4 reads an import row, and one with only the required columns', () => {
    const { roundMode: _mode, itemClass: _class, attributes: _values, ...requiredOnly } = importRow;

    expect(itemImportRowSchema.parse(importRow)).toEqual(importRow);
    expect(itemImportRowSchema.parse(requiredOnly)).toEqual({
      ...requiredOnly,
      roundMode: 'half-up',
      itemClass: null,
      attributes: {},
    });
  });

  it.each([
    ['blank', '  '],
    ['longer than a stored text', 'x'.repeat(1001)],
  ])('#1452 TC4 refuses an import row whose attribute cell is %s', (_name, cell) => {
    expect(
      fieldOf(itemImportRowSchema.safeParse({ ...importRow, attributes: { attr_a: cell } })),
    ).toBe('attributes.attr_a');
  });

  it('#1452 TC4 refuses an import row with an unknown field', () => {
    expect(itemImportRowSchema.safeParse({ ...importRow, vendor: 'V-1' }).success).toBe(false);
  });

  it('#1452 TC4 names the column that refused a preview row', () => {
    const preview = {
      rows: [
        { rowNumber: 2, code: 'ITEM-1', name: 'Item one', outcome: 'ready', refusals: [] },
        {
          rowNumber: 3,
          code: null,
          name: null,
          outcome: 'refused',
          refusals: [{ column: 'code', message: 'Code is required.' }],
        },
      ],
      readyCount: 1,
      refusedCount: 1,
    };

    expect(itemImportPreviewSchema.parse(preview)).toEqual(preview);
  });

  it('#1452 TC5 refuses a commit without a command id', () => {
    expect(commitItemImportSchema.parse({ commandId: id, rows: [importRow] }).commandId).toBe(id);
    expect(fieldOf(commitItemImportSchema.safeParse({ rows: [importRow] }))).toBe('commandId');
    expect(fieldOf(itemImportCommitUploadSchema.safeParse({ fileFormat: 'csv' }))).toBe(
      'commandId',
    );
  });

  it('#1452 TC5 refuses a list row that does not say its attributes', () => {
    const { attributes: _attributes, ...rowWithoutAttributes } = listRow;

    expect(itemListRowSchema.parse(listRow).attributes).toEqual([attribute]);
    expect(fieldOf(itemListRowSchema.safeParse(rowWithoutAttributes))).toBe('attributes');
  });
});
