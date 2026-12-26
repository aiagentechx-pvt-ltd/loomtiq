import type { SaveRecipeVersionCommand } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { publishRecipeVersionCommand, saveRecipeVersionCommand } from '@loomtiq/production';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import { idOf } from './seed-issue';
import {
  BULK_ITEM,
  CAN_LABEL,
  FINISHED_ITEM,
  PIECE,
  paintsBatchRecipe,
  paintsFilling,
  paintsPackSizes,
} from './seed-paints-data';
import type { PaintsSeedInput } from './seed-paints-stock';

type Ids = Readonly<Record<string, string>>;

const ONE_PIECE = { value: '1', unit: PIECE };
const EXACTLY = { underPercent: '0', overPercent: '0' };
const NO_LINK = { linkAttributeKey: null, linkRule: null };

export function batchRecipeBody(itemIds: Ids): SaveRecipeVersionCommand {
  const { batchUnit, lines, balanceItemCode, tolerance } = paintsBatchRecipe;
  const bulkId = idOf(itemIds, BULK_ITEM, 'item');
  return {
    commandId: uuidv7(),
    recipe: { kind: 'new', outputItemId: bulkId, outputVariantId: null },
    basis: 'by_percentage',
    batchUnit,
    lines: lines.map(({ itemCode, percentage, stage }) => ({
      itemId: idOf(itemIds, itemCode, 'item'),
      variantId: null,
      stage,
      tolerance: { ...tolerance },
      ...NO_LINK,
      percentage,
      balance: itemCode === balanceItemCode,
    })),
    outputs: [
      {
        role: 'main',
        itemId: bulkId,
        variantId: null,
        expected: { kind: 'share', percent: '100' },
      },
    ],
  };
}

/** What one can takes: its litres of bulk, the empty can and a label. */
export function fillingRecipeBody(
  { itemIds, variantIds }: { itemIds: Ids; variantIds: Ids },
  { variantCode, litres, packageCode }: (typeof paintsPackSizes)[number],
): SaveRecipeVersionCommand {
  const { volumeUnit, linkAttributeKey, linkRule } = paintsFilling;
  const finished = {
    itemId: idOf(itemIds, FINISHED_ITEM, 'item'),
    variantId: idOf(variantIds, variantCode, 'variant'),
  };
  const lineOf = (itemCode: string) => ({
    itemId: idOf(itemIds, itemCode, 'item'),
    variantId: null,
    stage: null,
    tolerance: EXACTLY,
  });
  return {
    commandId: uuidv7(),
    recipe: {
      kind: 'new',
      outputItemId: finished.itemId,
      outputVariantId: finished.variantId,
    },
    basis: 'by_quantity',
    baseBatch: ONE_PIECE,
    lines: [
      {
        ...lineOf(BULK_ITEM),
        quantity: { value: litres, unit: volumeUnit },
        linkAttributeKey,
        linkRule,
      },
      { ...lineOf(packageCode), quantity: ONE_PIECE, ...NO_LINK },
      { ...lineOf(CAN_LABEL), quantity: ONE_PIECE, ...NO_LINK },
    ],
    outputs: [{ role: 'main', ...finished, expected: { kind: 'quantity', quantity: ONE_PIECE } }],
  };
}

/**
 * Writes and publishes the recipes. A version is published by somebody else than its author, and one
 * person runs the seed, so an invented technologist of the plant is the author.
 */
export async function seedPaintsRecipes(
  { caller, ports, itemIds }: PaintsSeedInput,
  variantIds: Ids,
): Promise<void> {
  const technologist: WriteCaller = {
    ...caller,
    actor: { type: 'user', id: uuidv7(), label: 'Demo paint technologist' },
  };
  const save = saveRecipeVersionCommand(ports.production);
  const bodies = [
    batchRecipeBody(itemIds),
    ...paintsPackSizes.map((size) => fillingRecipeBody({ itemIds, variantIds }, size)),
  ];
  for (const body of bodies) {
    const { data: draft } = await executeCommand(technologist, save, body);
    await executeCommand(caller, publishRecipeVersionCommand, {
      commandId: uuidv7(),
      recipeVersionId: draft.recipeVersionId,
      expectedVersion: draft.version,
    });
  }
}
