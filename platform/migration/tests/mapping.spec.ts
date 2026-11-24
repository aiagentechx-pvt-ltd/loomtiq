import {
  applyMapping,
  createNameSimilaritySuggester,
  ImportMappingError,
  InMemoryMappingRepository,
  type MappingDefinition,
} from '../src';
import { isoSpec, itemFields, itemMapping, itemTable, TENANT } from './helpers';

describe('applyMapping', () => {
  it('maps columns, translates codes and coerces types', () => {
    const rows = applyMapping(itemTable(), itemMapping, itemFields, isoSpec);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.issues).toEqual([]);
    expect(rows[0]?.values).toMatchObject({ itemCode: 'YARN-C', status: 'active', unitPrice: '185.50', openingQty: '120.000' });
    expect(rows[1]?.values['unitPrice']).toBe('1250.00');
    expect(rows[2]?.values['status']).toBe('inactive');
  });

  it('applies defaults to blank cells and unmapped fields', () => {
    const table = { headers: ['Code'], rows: [{ rowNumber: 2, cells: ['A1'] }] };
    const mapping: MappingDefinition = {
      sourceSystem: 's',
      entity: 'item',
      columns: [{ source: 'Code', target: 'itemCode' }],
      defaults: { status: 'active', warehouse: 'GD-MAIN' },
    };
    const [row] = applyMapping(table, mapping, itemFields, isoSpec);
    expect(row?.values).toMatchObject({ status: 'active', warehouse: 'GD-MAIN' });
    expect(row?.issues.map((i) => i.field)).toEqual(['itemName']); // required, no source, no default
  });

  it('names the row and column of each problem and never guesses', () => {
    const rows = applyMapping(itemTable('items-dirty.csv'), itemMapping, itemFields, isoSpec);
    const bad = rows[0]?.issues[0];
    expect(bad).toMatchObject({ rowNumber: 2, field: 'openingDate', column: 'Opening Date', code: 'invalid' });
    expect(bad?.message).toMatch(/Row 2, column "Opening Date"/);
    expect(rows[2]?.issues[0]).toMatchObject({ code: 'required', field: 'itemCode' });
    const codes = rows[3]?.issues.map((i) => i.code);
    expect(codes).toEqual(['translation', 'invalid', 'invalid']); // status Z, price 10.125, date 2025-13-01
  });

  it('rejects a mapping that does not fit the file or the fields', () => {
    const table = itemTable();
    const bad = (columns: MappingDefinition['columns']) => () =>
      applyMapping(table, { ...itemMapping, columns }, itemFields, isoSpec);
    expect(bad([{ source: 'Nope', target: 'itemCode' }])).toThrow(ImportMappingError);
    expect(bad([{ source: 'Item Code', target: 'nope' }])).toThrow(/does not exist/);
    expect(
      bad([
        { source: 'Item Code', target: 'itemCode' },
        { source: 'Item Name', target: 'itemCode' },
      ]),
    ).toThrow(/twice/);
  });
});

describe('mapping repository', () => {
  it('saves a mapping per source system and entity, per tenant', async () => {
    const repo = new InMemoryMappingRepository();
    await repo.save(TENANT, itemMapping);
    expect(await repo.get(TENANT, 'legacy-stock', 'item')).toEqual(itemMapping);
    expect(await repo.get('other-tenant', 'legacy-stock', 'item')).toBeUndefined();
    expect(await repo.list(TENANT, 'legacy-stock')).toHaveLength(1);
    expect(await repo.list(TENANT, 'another-system')).toHaveLength(0);
    await repo.save(TENANT, { ...itemMapping, defaults: { status: 'active' } });
    expect(await repo.list(TENANT)).toHaveLength(1);
  });
});

describe('name similarity suggester', () => {
  it('suggests one source per field with a confidence', async () => {
    const suggester = createNameSimilaritySuggester();
    const result = await suggester.suggest({
      sourceHeaders: ['Item Code', 'item_name', 'Warehouse Name', 'Remarks'],
      sampleValues: {},
      targetFields: [
        { name: 'itemCode', type: 'text' },
        { name: 'itemName', type: 'text' },
        { name: 'warehouse', type: 'text' },
        { name: 'unitPrice', type: 'decimal' },
      ],
    });
    const byTarget = Object.fromEntries(result.columns.map((c) => [c.target, c]));
    expect(byTarget['itemCode']).toMatchObject({ source: 'Item Code', confidence: 1 });
    expect(byTarget['itemName']?.source).toBe('item_name');
    expect(byTarget['warehouse']?.source).toBe('Warehouse Name');
    expect(result.unmappedTargets).toEqual(['unitPrice']);
    expect(result.unmappedSources).toEqual(['Remarks']);
  });
});
