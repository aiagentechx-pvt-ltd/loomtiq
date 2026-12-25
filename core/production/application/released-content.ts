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
import { itemText, requireUsableItems } from './item-lookup';
import { requirePublishedVersion } from './order-content';
import type { ItemRecord, ProductionPorts } from './ports';
import { copiedLines, copiedOutputs, itemIn, scaledVersion } from './recipe-copy';
import { ProductionRefusal, refuseField } from './refusal';

/** Where a refusal points: the request names the order alone. */
const ORDER_FIELD = 'orderId';

interface ReleasedContent {
  readonly lines: readonly OrderLineCopy[];
  readonly outputs: readonly OrderOutputCopy[];
  readonly toRequest: readonly RequestedStock[];
}

interface PackedVersion {
  readonly output: OrderOutputRow;
  readonly version: RecipeVersionRow;
}

const partsOfVersion = ({ lines, outputs }: VersionParts, { id }: RecipeVersionRow) => ({
  lines: lines.filter(({ recipeVersionId }) => recipeVersionId === id),
  outputs: outputs.filter(({ recipeVersionId }) => recipeVersionId === id),
});

/** The newest published version by quantity of every packed item. It keeps its status until commit. */
async function holdPackedVersions(
  tx: AppDatabase,
  packed: readonly OrderOutputRow[],
): Promise<PackedVersion[]> {
  const found = await holdPublishedByQuantity(tx, packed);
  return packed.map((output) => {
    const newest = found.find(({ recipe }) => {
      const { outputItemId: itemId, outputVariantId: variantId } = recipe;
      return itemText({ itemId, variantId }) === itemText(output);
    });
    if (newest === undefined) {
      const refusal = productionOrderErrors.packedRecipeMissing;
      throw new ProductionRefusal(refusal, ORDER_FIELD, itemText(output));
    }
    return { output, version: newest.version };
  });
}

/** Refuses a recipe that cannot fill pieces from what this order makes. */
function assertPacksOrder(
  { output, version }: PackedVersion,
  { lines }: VersionParts,
  order: OrderRow,
): void {
  if (!lines.some((line) => itemText(line) === itemText(order))) {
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
  /** What is packed is made by this order. A line of its own recipe with the same item is not: that is stock put in. */
  const isPackedBulk = (line: OrderLineCopy) =>
    line.packedOutputNumber !== null && itemText(line) === itemText(order);
  return lines
    .filter((line) => !isPackedBulk(line))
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

function assertFitsTables({ lines, toRequest }: ReleasedContent): void {
  const vanished = lines.find(({ exactValue }) => parseDecimal(exactValue).isZero());
  if (vanished !== undefined) {
    refuseField(ORDER_FIELD, `The quantity is too small for line ${vanished.lineNumber}.`);
  }
  const { linesMax } = inventoryCommandLimits;
  if (toRequest.length > linesMax) {
    refuseField(
      ORDER_FIELD,
      `The order needs ${toRequest.length} materials, and a material request takes ${linesMax}.`,
    );
  }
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
  const versionIds = [version.id, ...packed.map((one) => one.version.id)];
  const parts = await partsOf(tx, versionIds);
  const ownParts = partsOfVersion(parts, version);
  const named = [...parts.lines, ...ownParts.outputs, ...packedOutputs];
  const items = await lookUpUsable(tx, ports, named);

  const own = { version, parts: ownParts, items };
  const scaled = scaledVersion(own, { value: order.quantityValue, unit: order.quantityUnit });
  if (scaled.kind === 'residue_does_not_fit') {
    const { value, unit } = scaled.quantity;
    const left = `${value} ${unit} on line ${scaled.lineNumber}`;
    throw new ProductionRefusal(productionOrderErrors.residueDoesNotFit, ORDER_FIELD, left);
  }
  const placement = { afterLine: 0, packedOutputNumber: null };
  const lines = copiedLines(own, scaled, placement);
  for (const one of packed) {
    const { output } = one;
    // The order lists what it packs itself: of the packed item's recipe it copies the lines alone.
    const ofPacked = { lines: partsOfVersion(parts, one.version).lines, outputs: [] };
    const copy = { version: one.version, parts: ofPacked, items };
    assertPacksOrder(one, copy.parts, order);
    const pieces = { value: output.expectedValue, unit: output.expectedUnit };
    const ofPieces = scaledVersion(copy, pieces);
    if (ofPieces.kind !== 'scaled') {
      throw new Error(`Version ${one.version.id} is by quantity, which leaves no residue.`);
    }
    const { outputNumber: packedOutputNumber } = output;
    lines.push(...copiedLines(copy, ofPieces, { afterLine: lines.length, packedOutputNumber }));
  }
  const outputs = [
    ...copiedOutputs(own, scaled),
    ...packed.map((one) => ({ ...one.output, packedRecipeVersionId: one.version.id })),
  ];
  const toRequest = requestedStock(storeLines(lines, order, items));
  const content = { lines, outputs, toRequest };
  assertFitsTables(content);
  return content;
}
