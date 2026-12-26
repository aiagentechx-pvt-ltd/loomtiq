import { inventoryCommandLimits, productionOrderErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal } from '@loomtiq/decimal';
import { lineLimits, requestedStock, type RequestedStock } from '../domain';
import { convertsTo } from '../domain/exact-conversion';
import {
  packedOutputsOf,
  type OrderLineCopy,
  type OrderOutputCopy,
  type OrderOutputRow,
  type OrderRow,
} from '../infra/order-repository';
import { holdPublishedByQuantity, partsOf } from '../infra/recipe-queries';
import type { RecipeVersionRow, VersionParts } from '../infra/recipe-repository';
import { takesBulk } from './bulk-line';
import { ORDER_FIELD } from './held-order';
import { itemText, requireUsableItems } from './item-lookup';
import { requirePublishedVersion } from './order-content';
import type { ItemRecord, ProductionPorts } from './ports';
import {
  copiedLines,
  copiedOutputs,
  itemIn,
  scaledVersion,
  type VersionToCopy,
} from './recipe-copy';
import { ProductionRefusal, refuseField } from './refusal';

/** They go to the database in one statement, which takes about 2,700. */
const ORDER_LINES_MAX = 2000;

interface ReleasedContent {
  readonly lines: readonly OrderLineCopy[];
  readonly outputs: readonly OrderOutputCopy[];
  readonly toRequest: readonly RequestedStock[];
}

interface PackedVersion {
  readonly output: OrderOutputRow;
  readonly version: RecipeVersionRow;
}

/** The lines and outputs of one version, from those of several. */
export const partsOfVersion = ({ lines, outputs }: VersionParts, { id }: RecipeVersionRow) => ({
  lines: lines.filter(({ recipeVersionId }) => recipeVersionId === id),
  outputs: outputs.filter(({ recipeVersionId }) => recipeVersionId === id),
});

/** `published` are the versions of several items, the newest first. */
export const newestVersionFor = (
  published: Awaited<ReturnType<typeof holdPublishedByQuantity>>,
  output: OrderOutputRow,
): RecipeVersionRow | undefined =>
  published.find(
    ({ recipe: { outputItemId: itemId, outputVariantId: variantId } }) =>
      itemText({ itemId, variantId }) === itemText(output),
  )?.version;

/** The newest published version by quantity of every packed item. It keeps its status until commit. */
async function holdPackedVersions(
  tx: AppDatabase,
  packed: readonly OrderOutputRow[],
): Promise<PackedVersion[]> {
  const found = await holdPublishedByQuantity(tx, packed);
  return packed.map((output) => {
    const version = newestVersionFor(found, output);
    if (version === undefined) {
      const refusal = productionOrderErrors.packedRecipeMissing;
      throw new ProductionRefusal(refusal, ORDER_FIELD, itemText(output));
    }
    return { output, version };
  });
}

const takesOrderItem = ({ lines }: VersionParts, order: OrderRow) =>
  lines.some((line) => itemText(line) === itemText(order));

/** Whether a recipe can fill pieces from what this order makes. */
export const packsOrder = (
  { output, version }: PackedVersion,
  parts: VersionParts,
  order: OrderRow,
): boolean => takesOrderItem(parts, order) && convertsTo(output.expectedUnit, version.batchUnit);

/** Refuses a recipe that cannot fill pieces from what this order makes. `packsOrder` tests the same for the preview of a draft: change both together. */
function assertPacksOrder(
  { output, version }: PackedVersion,
  parts: VersionParts,
  order: OrderRow,
): void {
  if (!takesOrderItem(parts, order)) {
    const refusal = productionOrderErrors.packedRecipeUnrelated;
    throw new ProductionRefusal(refusal, ORDER_FIELD, itemText(output));
  }
  if (!convertsTo(output.expectedUnit, version.batchUnit)) {
    refuseField(
      ORDER_FIELD,
      `The recipe of packed item ${itemText(output)} is for ${version.batchUnit}, not for a count of ${output.expectedUnit}.`,
    );
  }
}

/** Every item the order will name must be active now, not only when its recipe was written. */
function lookUpUsable(
  tx: AppDatabase,
  ports: ProductionPorts,
  named: readonly { itemId: string; variantId: string | null }[],
) {
  const refs = named.map(({ itemId, variantId }) => ({ itemId, variantId, field: ORDER_FIELD }));
  return requireUsableItems(tx, ports, { refs, refusal: productionOrderErrors.itemInactive });
}

/** The most that each line may take, for the lines whose material comes from the store. */
function storeLines(
  lines: readonly OrderLineCopy[],
  order: OrderRow,
  items: ReadonlyMap<string, ItemRecord>,
) {
  return lines
    .filter((line) => !takesBulk(line, order))
    .map((line) => {
      const { itemId, variantId, roundedValue, baseUnit, underPercent, overPercent } = line;
      const limits = lineLimits({
        rounded: roundedValue === null ? null : { value: roundedValue, unit: baseUnit },
        baseDecimals: itemIn(items, itemId).baseDecimals,
        underPercent,
        overPercent,
        deviations: [],
      });
      return { itemId, variantId, upperLimit: limits?.upper ?? null };
    });
}

/**
 * A small line of a small order may leave nothing at the decimals of its item, and a balance line may
 * give its all to the rounding of the others. The product would then be made without it. A linked
 * line has no rounded figure, so only its exact one counts.
 */
function assertNoLineIsZero(lines: readonly OrderLineCopy[]): void {
  const vanished = lines.find(({ exactValue, roundedValue }) =>
    parseDecimal(roundedValue ?? exactValue).isZero(),
  );
  if (vanished !== undefined) {
    refuseField(ORDER_FIELD, `The quantity is too small for line ${vanished.lineNumber}.`);
  }
}

function assertNotTooMany(counted: number, max: number, what: string): void {
  if (counted > max) {
    refuseField(ORDER_FIELD, `The order has ${counted} ${what}, and ${max} is the most.`);
  }
}

type CopiedContent = Pick<ReleasedContent, 'lines' | 'outputs'>;

function copyOwnRecipe(own: VersionToCopy, order: OrderRow): CopiedContent {
  const scaled = scaledVersion(own, { value: order.quantityValue, unit: order.quantityUnit });
  if (scaled.kind === 'residue_does_not_fit') {
    const { value, unit } = scaled.quantity;
    const left = `${value} ${unit} on line ${scaled.lineNumber}`;
    throw new ProductionRefusal(productionOrderErrors.residueDoesNotFit, ORDER_FIELD, left);
  }
  return {
    lines: copiedLines(own, scaled, { afterLine: 0, packedOutputNumber: null }),
    outputs: copiedOutputs(own, scaled),
  };
}

/** The lines of a packed item's recipe for its count of pieces. The order lists itself what it packs, so the outputs of that recipe are not copied. */
export function copyPackedLines(
  recipe: VersionToCopy,
  output: OrderOutputRow,
  afterLine: number,
): OrderLineCopy[] {
  const { outputNumber: packedOutputNumber, expectedValue: value, expectedUnit: unit } = output;
  const copy = { ...recipe, parts: { lines: recipe.parts.lines, outputs: [] } };
  const scaled = scaledVersion(copy, { value, unit });
  if (scaled.kind !== 'scaled') {
    throw new Error(`Version ${recipe.version.id} is by quantity, which leaves no residue.`);
  }
  return copiedLines(copy, scaled, { afterLine, packedOutputNumber });
}

/** The order's own copy of its recipe and of those of its packed items, and the stock it needs (ADR-0039 D3, D5, D6). */
export async function releasedContentOf(
  tx: AppDatabase,
  order: OrderRow,
  ports: ProductionPorts,
): Promise<ReleasedContent> {
  const version = await requirePublishedVersion(tx, order, ORDER_FIELD);
  const packedOutputs = await packedOutputsOf(tx, order.id);
  const packed = await holdPackedVersions(tx, packedOutputs);
  const allParts = await partsOf(tx, [version.id, ...packed.map((item) => item.version.id)]);
  const parts = partsOfVersion(allParts, version);
  const named = [...allParts.lines, ...parts.outputs, ...packedOutputs];
  const items = await lookUpUsable(tx, ports, named);

  const own = copyOwnRecipe({ version, parts, items }, order);
  const lines = [...own.lines];
  for (const packedItem of packed) {
    const { output, version: packedVersion } = packedItem;
    const packedParts = partsOfVersion(allParts, packedVersion);
    assertPacksOrder(packedItem, packedParts, order);
    const recipe = { version: packedVersion, parts: packedParts, items };
    lines.push(...copyPackedLines(recipe, output, lines.length));
  }
  const outputs = [
    ...own.outputs,
    ...packed.map(({ output, version: { id } }) => ({ ...output, packedRecipeVersionId: id })),
  ];
  const toRequest = requestedStock(storeLines(lines, order, items));
  assertNoLineIsZero(lines);
  assertNotTooMany(lines.length, ORDER_LINES_MAX, 'lines');
  assertNotTooMany(toRequest.length, inventoryCommandLimits.linesMax, 'materials to request');
  return { lines, outputs, toRequest };
}
