import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import {
  packedOutputsOf,
  type OrderLineCopy,
  type OrderOutputCopy,
  type OrderRow,
} from '../infra/order-repository';
import { holdPublishedByQuantity, partsOf } from '../infra/recipe-queries';
import type { RecipeVersionRow } from '../infra/recipe-repository';
import { lookUpItems } from './item-lookup';
import type { ProductionPorts } from './ports';
import { copiedLines, copiedOutputs, scaledVersion } from './recipe-copy';
import { copyPackedLines, newestVersionFor, packsOrder, partsOfVersion } from './released-content';

/** What a release would copy into an order now. */
export interface OrderPreview {
  readonly lines: readonly OrderLineCopy[];
  readonly outputs: readonly OrderOutputCopy[];
  /** Set when the rounding difference fits no line. Nothing is scaled then, so there are no lines and only the packed outputs, and a release is refused. */
  readonly unplacedResidue: { readonly quantity: Quantity; readonly lineNumber: number } | null;
}

/**
 * The scaled lines of a draft (ADR-0039 D3). A release refuses what it cannot use; a preview leaves
 * it out, so a draft can be opened whatever became of its recipes.
 */
export async function previewOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  { order, version }: { readonly order: OrderRow; readonly version: RecipeVersionRow },
): Promise<OrderPreview> {
  const packedOutputs = await packedOutputsOf(tx, order.id);
  const published = await holdPublishedByQuantity(tx, packedOutputs);
  const packed = packedOutputs.map((output) => ({
    output,
    version: newestVersionFor(published, output),
  }));
  const packedVersionIds = packed.flatMap((item) => item.version?.id ?? []);
  const allParts = await partsOf(tx, [version.id, ...packedVersionIds]);
  const parts = partsOfVersion(allParts, version);
  const { items } = await lookUpItems(tx, ports, [...allParts.lines, ...allParts.outputs]);

  const own = { version, parts, items };
  const scaled = scaledVersion(own, { value: order.quantityValue, unit: order.quantityUnit });
  if (scaled.kind === 'residue_does_not_fit') {
    return { lines: [], outputs: packedOutputs, unplacedResidue: scaled };
  }
  const lines = copiedLines(own, scaled, { afterLine: 0, packedOutputNumber: null });
  for (const { output, version: packedVersion } of packed) {
    if (packedVersion === undefined) {
      continue;
    }
    const packedParts = partsOfVersion(allParts, packedVersion);
    if (packsOrder({ output, version: packedVersion }, packedParts, order)) {
      const recipe = { version: packedVersion, parts: packedParts, items };
      lines.push(...copyPackedLines(recipe, output, lines.length));
    }
  }
  return {
    lines,
    outputs: [...copiedOutputs(own, scaled), ...packedOutputs],
    unplacedResidue: null,
  };
}
