import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { applyItemChange } from '../../index';
import { findOrCreateLots } from '../../infra/lot-repository';
import { lot } from '../../infra/schema';
import { homeTenant } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import { writeStamp } from './stock-seed';
import { readIndexDefinition } from './stock-count-index.sql-escape';

const database = useTestDatabase();

describe('INV-F2 indexes for the scan resolver', () => {
  it.each([
    ['handling_unit_tenant_code_folded_idx', '(tenant_id, code_folded)'],
    ['lot_tenant_code_folded_idx', '(tenant_id, code_folded)'],
    ['location_tenant_path_folded_idx', '(tenant_id, path_folded)'],
    ['item_variant_copy_tenant_gtin_idx', '(tenant_id, gtin)'],
  ])('INV-F2 TC3 has index %s on %s within a tenant', async (indexName, columns) => {
    const definition = await readIndexDefinition(database.adminUrl, indexName);
    expect(definition).toContain(columns);
  });

  it('INV-F2 TC3 keeps the code of a new lot folded to lower case without the writer setting it', async () => {
    const user = homeTenant(database).users.corporate;
    const folded = await asUser(database, user, async (tx) => {
      const item = sampleItem({ code: 'FOLD' });
      await applyItemChange({ tx, tenantId: user.tenantId, change: { item, variant: null } });
      await findOrCreateLots(tx, writeStamp(user), [
        {
          itemId: item.id,
          code: 'Lot-Mixed-7',
          originPartyId: null,
          originLotCode: null,
          manufactureDate: null,
          expiryDate: null,
          expirySource: null,
          retestDate: null,
        },
      ]);
      return tx.select({ codeFolded: lot.codeFolded }).from(lot).where(eq(lot.itemId, item.id));
    });
    expect(folded).toEqual([{ codeFolded: 'lot-mixed-7' }]);
  });
});
