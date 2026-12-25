import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { applyItemChange, readLotCodes, readVariantCodes } from '../../index';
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
      const stored = await findOrCreateLots(tx, writeStamp(clerk()), [
        {
          itemId: item.id,
          code: 'LOT-A',
          originPartyId: null,
          originLotCode: null,
          manufactureDate: null,
          expiryDate: null,
          expirySource: null,
          retestDate: null,
        },
      ]);
      const lot = stored.get(item.id)?.get('LOT-A');
      if (!lot) {
        throw new Error('The lot was not stored.');
      }
      return { variantId: variant.id, lotId: lot.id };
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
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await codesSeenBy(tenantBranchUser(otherTenant, 0), seeded)).toEqual({
      variants: new Map(),
      lots: new Map(),
    });
  });
});
