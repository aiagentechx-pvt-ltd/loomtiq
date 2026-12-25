import { kilograms } from './floor-command-fixture';
import { planner, publish, saveDraft, tolerance, type Wired } from './order-command-fixture';
import { byPercentage, byQuantity, items, orders } from './recipe-command-fixture';

export const pieces = (value: string) => ({ value, unit: 'H87' });

/** Half a kilogram of the bulk and one label for a piece. */
const packedRecipe = (bulkLine: object = {}) => ({
  recipe: { kind: 'new', outputItemId: items.packed.id },
  ...byQuantity,
  baseBatch: pieces('1'),
  lines: [
    { itemId: items.made.id, quantity: kilograms('0.5'), tolerance, ...bulkLine },
    { itemId: items.label.id, quantity: pieces('1'), tolerance },
  ],
  outputs: [{ role: 'main', itemId: items.packed.id, expected: { kind: 'share', percent: '100' } }],
});

interface PackedOrderChange {
  /** On the line of the packed item that uses the bulk. */
  readonly bulkLine?: object;
  /** Of the order's own recipe. */
  readonly lines?: readonly object[];
}

/** Releases an order of 1,000 kg that is packed in 800 pieces, and gives its id. */
export async function releasePackedOrder(
  wired: Wired,
  { bulkLine = {}, lines = byPercentage.lines }: PackedOrderChange = {},
): Promise<string> {
  await publish(packedRecipe(bulkLine));
  const { recipeVersionId } = await publish({ ...byPercentage, lines });
  const packedOutputs = [{ itemId: items.packed.id, quantity: pieces('800') }];
  const draft = await saveDraft(wired, { recipeVersionId, packedOutputs });
  const { data: released } = await orders(wired.ports).release(planner(), draft);
  return released.orderId;
}
