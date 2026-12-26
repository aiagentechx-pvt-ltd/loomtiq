import {
  createItemSchema,
  createItemVariantSchema,
  openingBalanceCommandSchema,
  saveRecipeVersionCommandSchema,
  setTrackingDimensionsSchema,
} from '@loomtiq/contracts';
import { createDatabase, uuidv7 } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import { attributeDefinitionsPackSchema, placeZonesPackSchema } from '@loomtiq/inventory';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { DEFAULT_EDITION, PACKS_ROOT } from '../modules/edition';
import { NEEDED_PAINTS_SEED_KEYS, PAINTS_NUMBER_SERIES, seedPaints } from './seed-paints';
import { quantityOf } from './seed-issue';
import {
  FINISHED_ITEM,
  paintsBatchRecipe,
  paintsCompany,
  paintsFilling,
  paintsItems,
  paintsLotMaterials,
  paintsOpeningCans,
  paintsOpeningMaterials,
  paintsOpeningSolvent,
  paintsOrganisation,
  paintsPackSizes,
  paintsPlaceRules,
  paintsShelfLives,
} from './seed-paints-data';
import { batchRecipeBody, fillingRecipeBody } from './seed-paints-recipes';
import { paintsRoles, paintsUsers } from './seed-paints-roles';

const paintsPack = join(PACKS_ROOT, 'industry', 'paints');
const paintsEdition = { industry: { id: 'paints', root: paintsPack }, countries: [] };

/** A database no test reaches: its pool never connects unless a query runs, and none runs. */
const unusedDatabase = createDatabase(
  new Pool({ connectionString: 'postgresql://unused@127.0.0.1:1/unused' }),
);
const seedInput = {
  db: unusedDatabase,
  tenantId: uuidv7(),
  userId: uuidv7(),
  granted: new Set<string>(NEEDED_PAINTS_SEED_KEYS),
};

const idsOf = (codes: readonly string[]) =>
  Object.fromEntries(codes.map((code) => [code, uuidv7()]));
const itemIds = idsOf(paintsItems.map(({ code }) => code));
const variantIds = idsOf(paintsPackSizes.map(({ variantCode }) => variantCode));

const keysOfRole = (roleCode: string): readonly string[] =>
  paintsRoles.find(({ code }) => code === roleCode)?.permissionKeys ?? [];
const keysOfUser = (userCode: string) =>
  keysOfRole(paintsUsers.find(({ code }) => code === userCode)?.roleCode ?? '');
const usersWith = (key: string) =>
  paintsUsers.filter(({ code }) => keysOfUser(code).includes(key)).map(({ code }) => code);

describe('#1528 the paints demo seed', () => {
  it('#1528 TC1 every item, pack size and shelf life passes its contract', () => {
    for (const { code, name, baseDecimals } of paintsItems) {
      expect(() =>
        createItemSchema.parse({ code, name, baseUnitId: uuidv7(), baseDecimals }),
      ).not.toThrow();
    }
    for (const { variantCode, label } of paintsPackSizes) {
      expect(() =>
        createItemVariantSchema.parse({ itemId: uuidv7(), code: variantCode, label }),
      ).not.toThrow();
    }
    for (const { itemCode, ...lives } of paintsShelfLives) {
      expect(() =>
        setTrackingDimensionsSchema.parse({
          commandId: uuidv7(),
          itemId: itemIds[itemCode],
          lotTracked: true,
          expiryRequired: false,
          handlingUnitTracked: false,
          ...lives,
        }),
      ).not.toThrow();
    }
  });

  it('#1528 TC1 the recipes pass their contract', () => {
    const bodies = [
      batchRecipeBody(itemIds),
      ...paintsPackSizes.map((size) => fillingRecipeBody({ itemIds, variantIds }, size)),
    ];
    for (const body of bodies) {
      expect(() => saveRecipeVersionCommandSchema.parse(body)).not.toThrow();
    }
  });

  it('#1528 TC1 opening stock names a lot for each item tracked by lot, and for no other', () => {
    for (const { lines } of [paintsOpeningMaterials, paintsOpeningSolvent]) {
      for (const line of lines) {
        expect({ [line.itemCode]: 'lotCode' in line }).toEqual({
          [line.itemCode]: paintsLotMaterials.includes(line.itemCode),
        });
      }
    }
  });

  it('#1528 TC1 the opening stock passes its contract', () => {
    const toLocationId = uuidv7();
    const posted = { toLocationId, status: 'available' };
    const materials = [...paintsOpeningMaterials.lines, ...paintsOpeningSolvent.lines].map(
      (line) => ({
        ...posted,
        itemId: itemIds[line.itemCode],
        variantId: null,
        quantity: quantityOf(line.itemCode, line.value, paintsItems),
        ...('lotCode' in line ? { lot: { code: line.lotCode } } : {}),
      }),
    );
    const cans = paintsOpeningCans.lots.map(({ lotCode, value }) => ({
      ...posted,
      itemId: itemIds[FINISHED_ITEM],
      variantId: variantIds[paintsOpeningCans.variantCode],
      quantity: quantityOf(FINISHED_ITEM, value, paintsItems),
      lot: { code: lotCode, manufactureDate: '2026-10-01' },
    }));
    for (const lines of [materials, cans]) {
      expect(() =>
        openingBalanceCommandSchema.parse({
          commandId: uuidv7(),
          businessDate: '2026-12-08',
          lines,
        }),
      ).not.toThrow();
    }
  });

  it('#1528 TC1 every place rule names a zone of the pack', () => {
    const path = join(paintsPack, 'inventory', 'place-zones.json');
    const { zones } = placeZonesPackSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    const zoneKeys = zones.map(({ key }) => key);
    for (const { zoneKey } of paintsPlaceRules) {
      expect(zoneKeys).toContain(zoneKey);
    }
  });

  it('#1528 TC1 the density that links litres to kilograms is a lot attribute of the pack', () => {
    const path = join(paintsPack, 'inventory', 'attribute-definitions.json');
    const { attributes } = attributeDefinitionsPackSchema.parse(
      JSON.parse(readFileSync(path, 'utf8')),
    );
    const density = attributes.find(({ code }) => code === paintsFilling.linkAttributeKey);
    expect(density).toMatchObject({ appliesTo: ['lot'], unitCode: 'B35' });
  });

  it('#1528 TC2 it refuses to run for another industry, before it reads or writes', async () => {
    await expect(seedPaints({ ...seedInput, edition: DEFAULT_EDITION })).rejects.toThrow(
      /paints demo seed is for paints.*apparel/,
    );
  });

  it('#1528 TC2 it goes past the edition check for paints, and names a right that is missing', async () => {
    const granted = new Set(seedInput.granted);
    granted.delete('production.recipe.approve');
    await expect(seedPaints({ ...seedInput, granted, edition: paintsEdition })).rejects.toThrow(
      /needs these grants first: production\.recipe\.approve/,
    );
  });

  it('#1528 TC3 the percentages of the batch recipe add up to exactly 100', () => {
    const total = paintsBatchRecipe.lines.reduce(
      (sum, { percentage }) => addDecimal(sum, percentage),
      '0',
    );
    expect(total).toBe('100');
  });

  it('#1528 TC4 the finished item comes in packs of 1, 4, 10 and 20 litres', () => {
    expect(paintsPackSizes.map(({ litres }) => litres)).toEqual(['1', '4', '10', '20']);
  });

  it.each([paintsOrganisation.name, paintsCompany.name, paintsCompany.registeredName])(
    '#1528 TC5 the name "%s" says that the company is invented',
    (name) => {
      expect(name).toContain('Huewell Demo');
    },
  );

  it('#1528 TC6 the plant numbers its production orders', () => {
    expect(PAINTS_NUMBER_SERIES.map(({ documentType }) => documentType)).toContain(
      'production_order',
    );
  });

  it('#1528 TC7 one person plans and writes recipes, and another publishes them and accepts limits', () => {
    const planner = keysOfRole('production-planner');
    expect(planner).toEqual(
      expect.arrayContaining([
        'production.order.save',
        'production.order.approve',
        'production.order.view',
        'production.recipe.view',
        'production.recipe.save',
      ]),
    );
    expect(planner).not.toContain('production.recipe.approve');
    expect(keysOfRole('production-manager')).toEqual(
      expect.arrayContaining(['production.recipe.approve', 'production.dispensing.approve']),
    );
  });

  it('#1528 TC8 who dispenses is not who accepts a deviation', () => {
    const dispensers = usersWith('production.dispensing.save');
    const approvers = usersWith('production.dispensing.approve');
    expect(dispensers).toHaveLength(1);
    expect(approvers).toHaveLength(1);
    expect(dispensers).not.toEqual(approvers);
  });
});
