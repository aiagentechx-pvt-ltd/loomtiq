import {
  productionOrderErrors,
  productionOrderMessages,
  type SaveProductionOrderCommand,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { convertsTo } from '../domain/exact-conversion';
import type { OrderContent, PackedOutput } from '../infra/order-repository';
import { holdVersionWithRecipe, outputsOf } from '../infra/recipe-queries';
import { itemText, requireUsableItems } from './item-lookup';
import type { ItemRecord, ProductionPorts } from './ports';
import { storedRef } from './recipe-content';
import { ProductionRefusal, requirePort } from './refusal';

interface CheckedOrder {
  readonly content: OrderContent;
  readonly packedOutputs: readonly PackedOutput[];
}

function refuseField(field: string, message: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

async function requireProductionPlace(
  tx: AppDatabase,
  ports: ProductionPorts,
  { placeId, branchId }: { placeId: string; branchId: string },
): Promise<void> {
  const places = await requirePort(ports.lookupPlaces, 'lookupPlaces')(tx, [placeId]);
  const place = places.get(placeId);
  const isUsable = place?.active && place.locationType === 'production';
  if (!isUsable || place.branchId !== branchId) {
    throw new ProductionRefusal(
      productionOrderErrors.placeNotProduction,
      'productionPlaceId',
      place?.code ?? placeId,
    );
  }
}

/** The version named, which must be published and make this item. It stays published until commit. */
async function requirePublishedVersion(tx: AppDatabase, content: OrderContent) {
  const { recipeVersionId } = content;
  const found = await holdVersionWithRecipe(tx, recipeVersionId);
  const makesItem =
    found?.recipe.outputItemId === content.itemId &&
    found.recipe.outputVariantId === content.variantId;
  if (!makesItem || found.version.status !== 'published') {
    throw new ProductionRefusal(
      productionOrderErrors.recipeVersionNotUsable,
      'recipeVersionId',
      found?.version.status ?? recipeVersionId,
    );
  }
  return found.version;
}

/** A unit that is not in the table is the tenant's own, and says nothing about what it measures. */
const countsPieces = (unit: string) =>
  !isKnownUnit(unit) || ['count', 'pack'].includes(unitInfo(unit).dimension);

/** Pieces are counted in the item's own unit: another one could make a part of a piece of them. */
function assertCountedInPieces(
  packed: readonly PackedOutput[],
  items: ReadonlyMap<string, ItemRecord>,
): void {
  for (const [index, { itemId, expectedUnit }] of packed.entries()) {
    const baseUnit = items.get(itemId)?.baseUnit;
    if (expectedUnit !== baseUnit || !countsPieces(expectedUnit)) {
      refuseField(
        `packedOutputs.${index}.quantity.unit`,
        `${expectedUnit} is not a unit that counts the pieces of this item.`,
      );
    }
  }
}

/** The contract compares ids as they were sent, so an item repeated in capitals gets here. */
function assertPackedOnce(packed: readonly PackedOutput[]): void {
  if (new Set(packed.map(itemText)).size < packed.length) {
    refuseField('packedOutputs', productionOrderMessages.packedRepeated);
  }
}

/** What the request says, as the tables hold it, once every id and unit in it is known to be usable. */
export async function checkedOrderOf(
  tx: AppDatabase,
  input: SaveProductionOrderCommand,
  { branchId, ports }: { branchId: string; ports: ProductionPorts },
): Promise<CheckedOrder> {
  const content: OrderContent = {
    ...storedRef(input),
    quantityValue: input.quantity.value,
    quantityUnit: input.quantity.unit,
    productionPlaceId: input.productionPlaceId.toLowerCase(),
    neededBy: input.neededBy,
    recipeVersionId: input.recipeVersionId,
  };
  const version = await requirePublishedVersion(tx, content);
  if (!convertsTo(content.quantityUnit, version.batchUnit)) {
    refuseField(
      'quantity.unit',
      `${content.quantityUnit} does not convert to ${version.batchUnit}, the unit of the recipe.`,
    );
  }
  const recipeOutputs = await outputsOf(tx, [version.id]);
  const packedOutputs = input.packedOutputs.map(({ quantity, ...item }, index) => ({
    ...storedRef(item),
    /** After the outputs of the recipe, which join them at the release. */
    outputNumber: recipeOutputs.length + index + 1,
    expectedValue: quantity.value,
    expectedUnit: quantity.unit,
  }));
  assertPackedOnce(packedOutputs);
  const ofRecipe = new Set(recipeOutputs.map(itemText));
  const repeated = packedOutputs.findIndex((packed) => ofRecipe.has(itemText(packed)));
  const repeatedOutput = packedOutputs[repeated];
  if (repeatedOutput !== undefined) {
    throw new ProductionRefusal(
      productionOrderErrors.outputRepeated,
      `packedOutputs.${repeated}.itemId`,
      itemText(repeatedOutput),
    );
  }
  const refs = [
    { ...content, field: 'itemId' },
    ...packedOutputs.map((packed, index) => ({
      ...packed,
      field: `packedOutputs.${index}.itemId`,
    })),
  ];
  const refusal = productionOrderErrors.itemInactive;
  const items = await requireUsableItems(tx, ports, { refs, refusal });
  assertCountedInPieces(packedOutputs, items);
  await requireProductionPlace(tx, ports, { placeId: content.productionPlaceId, branchId });
  return { content, packedOutputs };
}
