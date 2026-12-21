import { Pool } from 'pg';
import { createDatabase } from '@loomtiq/db';
import { supplierDirectory } from './supplier-directory';

/** A typed database no test reaches: the fake reads below never use it. */
const tx = createDatabase(new Pool({ connectionString: 'postgresql://unused@127.0.0.1:1/unused' }));
const parties = [
  { id: 'id-active', code: 'SUP-0001', name: 'Supplier A', role: 'supplier', active: true },
  { id: 'id-inactive', code: 'SUP-0002', name: 'Supplier B', role: 'supplier', active: false },
  { id: 'id-other', code: 'CUS-0001', name: 'Another role', role: 'customer', active: true },
];
const directory = supplierDirectory({
  byIds: (_tx, ids) => Promise.resolve(parties.filter((party) => ids.includes(party.id))),
  byCodes: (_tx, codes) =>
    Promise.resolve(
      parties.filter((party) => codes.some((c) => c.toLowerCase() === party.code.toLowerCase())),
    ),
});

describe('SUP-H01 supplier directory', () => {
  it('SUP-H01 TC1 an active supplier is found and active', async () => {
    expect(await directory.supplierOf(tx, 'id-active')).toEqual({
      id: 'id-active',
      code: 'SUP-0001',
      name: 'Supplier A',
      active: true,
    });
  });

  it('SUP-H01 TC1 an inactive supplier is found and not active', async () => {
    expect(await directory.supplierOf(tx, 'id-inactive')).toEqual({
      id: 'id-inactive',
      code: 'SUP-0002',
      name: 'Supplier B',
      active: false,
    });
  });

  it('SUP-H01 TC1 a party with another role and an unknown id are null', async () => {
    expect(await directory.supplierOf(tx, 'id-other')).toBeNull();
    expect(await directory.supplierOf(tx, 'id-unknown')).toBeNull();
  });

  it('SUP-H01 TC1 a supplier is found by its code ignoring case, and another role is null', async () => {
    expect((await directory.supplierByCode(tx, 'sup-0001'))?.id).toBe('id-active');
    expect(await directory.supplierByCode(tx, 'cus-0001')).toBeNull();
    expect(await directory.supplierByCode(tx, 'SUP-9999')).toBeNull();
  });
});
