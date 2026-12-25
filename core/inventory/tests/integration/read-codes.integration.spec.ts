import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { applyItemChange, readLotCodes, readStoredLotNames, readVariantCodes } from '../../index';
import { findOrCreateLots } from '../../infra/lot-repository';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();
const clerk = () => tenantBranchUser(homeTenant(database), 0);

/** Codes are read as this user, for a variant, a lot and an id nobody has. */
function codesSeenBy(user: SeededUser, { variantId, lotId }: { variantId: string; lotId: string }) {
  return asUser(database, user, async (tx) => ({
    variants: await readVariantCodes(tx, [variantId, uuidv7()]),
    lots: await readLotCodes(tx, [lotId, uuidv7()]),
  }));
}

/** Stores a lot without any other fact and returns its id. */
async function storeLot(tx: AppDatabase, itemId: string, code: string): Promise<string> {
  const stored = await findOrCreateLots(tx, writeStamp(clerk()), [
    {
      itemId,
      code,
      originPartyId: null,
      originLotCode: null,
      manufactureDate: null,
      expiryDate: null,
      expirySource: null,
      retestDate: null,
    },
  ]);
  const lot = stored.get(itemId)?.get(code);
  if (!lot) {
    throw new Error('The lot was not stored.');
  }
  return lot.id;
}

function otherTenantsUser(): SeededUser {
  const [, otherTenant] = database.fixture.tenants;
  if (!otherTenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenantBranchUser(otherTenant, 0);
}

describe('read variant and lot codes', () => {
  beforeEach(async () => {
    await database.reset();
  });

  function seedVariantAndLot() {
    const { tenantId } = clerk();
    const item = sampleItem({ code: 'item_a' });
    const variant = sampleVariant(item.id, { code: 'variant_a' });
    return asUser(database, clerk(), async (tx) => {
      await applyItemChange({ tx, tenantId, change: { item, variant } });
      const lotId = await storeLot(tx, item.id, 'LOT-A');
      return { itemId: item.id, variantId: variant.id, lotId };
    });
  }

  it('#501 TC1 gives the code of each variant and lot, and leaves an unknown id out', async () => {
    const seeded = await seedVariantAndLot();

    expect(await codesSeenBy(clerk(), seeded)).toEqual({
      variants: new Map([[seeded.variantId, 'variant_a']]),
      lots: new Map([[seeded.lotId, 'LOT-A']]),
    });
  });

  it("#501 TC1 leaves out another tenant's variant and lot", async () => {
    const seeded = await seedVariantAndLot();

    expect(await codesSeenBy(otherTenantsUser(), seeded)).toEqual({
      variants: new Map(),
      lots: new Map(),
    });
  });

  it('#1854 TC1 gives the lots that are stored, by item and code', async () => {
    const { itemId } = await seedVariantAndLot();
    const asked = [
      { itemId, code: 'LOT-A' },
      { itemId, code: 'LOT-B' },
      { itemId: uuidv7(), code: 'LOT-A' },
    ];

    expect(await asUser(database, clerk(), (tx) => readStoredLotNames(tx, asked))).toEqual([
      { itemId, code: 'LOT-A' },
    ]);
  });

  it('#1854 TC2 gives a lot that was made earlier in the same transaction', async () => {
    const { itemId } = await seedVariantAndLot();
    const madeNow = { itemId, code: 'LOT-B' };

    const found = await asUser(database, clerk(), async (tx) => {
      await storeLot(tx, itemId, madeNow.code);
      return readStoredLotNames(tx, [madeNow]);
    });

    expect(found).toEqual([madeNow]);
  });

  it("#1854 TC3 leaves out another tenant's lot", async () => {
    const { itemId } = await seedVariantAndLot();

    const found = await asUser(database, otherTenantsUser(), (tx) =>
      readStoredLotNames(tx, [{ itemId, code: 'LOT-A' }]),
    );

    expect(found).toEqual([]);
  });
});
