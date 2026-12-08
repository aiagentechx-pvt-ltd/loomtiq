import { eq } from 'drizzle-orm';
import { masterPartyLimits, masterPartyMessages } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { defineTenantIsolation, type TenantIsolationSubject } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import {
  createItem,
  createParty,
  readItemsByCodes,
  readItemsByIds,
  readPartiesByCodes,
  readPartiesByIds,
} from '../../index';
import { findParty, insertParty } from '../../infra/party-repository';
import { party } from '../../infra/schema';
import { admin, branchUser, database, otherAdmin, scoped, UNIT_OK, write } from './helpers';

const supplier = { code: 'SUP-001', name: 'Acme Supplies' };

function partySubject(): TenantIsolationSubject {
  return {
    name: 'master_data.party',
    schema: 'master_data',
    table: 'party',
    ownership: 'tenant',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      const user = tenant.users.corporate;
      const stamp = { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 };
      await insertParty(tx, { id, code: 'ISO-PARTY', name: 'Isolated', role: 'supplier', stamp });
      return id;
    },
    readById: (tx, id) => findParty(tx, id),
    updateById: async (tx, id) =>
      (
        await tx
          .update(party)
          .set({ name: 'Touched' })
          .where(eq(party.id, id))
          .returning({ id: party.id })
      ).length,
    insertForeign: async (tx, actor, victim) => {
      const user = actor.users.corporate;
      await tx.insert(party).values({
        id: uuidv7(),
        ...stampInsert({
          tenantId: victim.id,
          actorId: user.id,
          at: new Date(),
          version: 1,
        }),
        code: 'FOR',
        name: 'Foreign',
        role: 'supplier',
      });
    },
  };
}

defineTenantIsolation(partySubject());

async function twoParties(): Promise<{ firstId: string; secondId: string }> {
  const first = await createParty(write(), supplier);
  const second = await createParty(write(), { code: 'SUP-002', name: 'Beta Traders' });
  return { firstId: first.data.id, secondId: second.data.id };
}

describe('master-data party', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MD-T03 TC1 creates a supplier with the standard columns', async () => {
    const created = await createParty(write(), supplier);
    const stored = await scoped(admin(), (tx) => findParty(tx, created.data.id));
    expect(stored).toMatchObject({
      ...supplier,
      role: 'supplier',
      active: true,
      version: 1,
      createdBy: admin().id,
      updatedBy: admin().id,
    });
    expect(created.data).toMatchObject({ ...supplier, role: 'supplier', active: true });
  });

  it('MD-T03 TC2 refuses a case-only code clash and allows the same code in another tenant', async () => {
    await createParty(write(), supplier);
    await expect(createParty(write(), { code: 'sup-001', name: 'Again' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'code', message: masterPartyMessages.codeTaken }],
    });
    await createParty(write(otherAdmin()), supplier);
  });

  it('MD-T03 TC2 refuses a blank name and a 41-character code', async () => {
    await expect(createParty(write(), { code: 'BLANK', name: '   ' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'name', message: masterPartyMessages.nameRequired }],
    });
    await expect(
      createParty(write(), { code: 'x'.repeat(masterPartyLimits.codeLength + 1), name: 'Long' }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
  });

  it('MD-T03 TC3 refuses a branch user and a caller without the save key', async () => {
    await expect(createParty(write(branchUser()), supplier)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      createParty(write(admin(), ['master-data.item.view']), supplier),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });

  it('MD-T03 TC4 returns the known parties, with their active flag, from one query', async () => {
    const { firstId, secondId } = await twoParties();
    await scoped(admin(), (tx) =>
      tx.update(party).set({ active: false }).where(eq(party.id, secondId)),
    );
    await scoped(admin(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const found = await readPartiesByIds(tx, [firstId, secondId, uuidv7()]);
      expect(selectSpy).toHaveBeenCalledTimes(1);
      expect(found.map((entry) => [entry.id, entry.active]).sort()).toEqual(
        [
          [firstId, true],
          [secondId, false],
        ].sort(),
      );
    });
  });

  it('MD-T03 TC4 refuses more ids than the limit', async () => {
    const ids = Array.from({ length: masterPartyLimits.lookupIdsMax + 1 }, () => uuidv7());
    await expect(scoped(admin(), (tx) => readPartiesByIds(tx, ids))).rejects.toMatchObject({
      code: 'WRITE-001',
    });
  });

  it('MD-T03 TC5 reads items by id with one query and an empty list with none', async () => {
    const bolt = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await scoped(admin(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const found = await readItemsByIds(tx, [bolt.data.id, uuidv7()]);
      expect(selectSpy).toHaveBeenCalledTimes(1);
      expect(found.map((entry) => entry.code)).toEqual(['BOLT']);
      selectSpy.mockClear();
      expect(await readItemsByIds(tx, [])).toEqual([]);
      expect(await readPartiesByIds(tx, [])).toEqual([]);
      expect(selectSpy).not.toHaveBeenCalled();
    });
  });

  it('MD-T03 TC6 hides the other tenant parties from a lookup', async () => {
    const { firstId } = await twoParties();
    const found = await scoped(otherAdmin(), (tx) => readPartiesByIds(tx, [firstId]));
    expect(found).toEqual([]);
  });

  it('#284 TC1 finds a party and an item by code ignoring case and leaves an unknown code out', async () => {
    const created = await createParty(write(), { code: 'SUP-BG-02', name: 'Bolt Gear' });
    await createItem(write(), {
      code: 'BOLT-M8',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await scoped(admin(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const parties = await readPartiesByCodes(tx, ['sup-bg-02', 'SUP-NONE']);
      expect(selectSpy).toHaveBeenCalledTimes(1);
      expect(parties.map((entry) => [entry.id, entry.code])).toEqual([
        [created.data.id, 'SUP-BG-02'],
      ]);
      selectSpy.mockClear();
      const items = await readItemsByCodes(tx, ['bolt-m8', 'NONE']);
      expect(selectSpy).toHaveBeenCalledTimes(1);
      expect(items.map((entry) => entry.code)).toEqual(['BOLT-M8']);
      selectSpy.mockClear();
      expect(await readPartiesByCodes(tx, [])).toEqual([]);
      expect(await readItemsByCodes(tx, [])).toEqual([]);
      expect(selectSpy).not.toHaveBeenCalled();
    });
  });

  it('#284 TC3 hides the other tenant codes from a code lookup', async () => {
    await createParty(write(), { code: 'SUP-BG-03', name: 'Gear Two' });
    await createItem(write(), {
      code: 'BOLT-M10',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await scoped(otherAdmin(), async (tx) => {
      expect(await readPartiesByCodes(tx, ['SUP-BG-03'])).toEqual([]);
      expect(await readItemsByCodes(tx, ['BOLT-M10'])).toEqual([]);
    });
  });
});
