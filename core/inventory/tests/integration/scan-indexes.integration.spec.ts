import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '@loomtiq/testing';
import { readIndexDefinition } from './stock-count-index.sql-escape';

const database = useTestDatabase();

describe('INV-F2 indexes for the scan resolver', () => {
  it('INV-F2 TC3 indexes handling unit and lot codes by lower case within a tenant', async () => {
    const unitIndex = await readIndexDefinition(
      database.adminUrl,
      'handling_unit_tenant_code_lower_idx',
    );
    const lotIndex = await readIndexDefinition(database.adminUrl, 'lot_tenant_code_lower_idx');
    expect(unitIndex).toContain('(tenant_id, lower(code))');
    expect(lotIndex).toContain('(tenant_id, lower(code))');
  });

  it('INV-F2 TC3 indexes variant GTINs within a tenant', async () => {
    const definition = await readIndexDefinition(
      database.adminUrl,
      'item_variant_copy_tenant_gtin_idx',
    );
    expect(definition).toContain('(tenant_id, gtin)');
  });
});
