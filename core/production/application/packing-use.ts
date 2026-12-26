import type { ProductionOrderPackingUse } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import { comparePackingUse, packedByLot, type PackedLot, type PostedMovement } from '../domain';
import {
  orderLinesOf,
  orderOutputsOf,
  type OrderLineRow,
  type OrderOutputRow,
  type OrderRow,
} from '../infra/order-repository';
import { takesBulk } from './bulk-line';
import { movementsOfOrder } from './held-order';
import { lookUpItems } from './item-lookup';
import { requireLot } from './packed-lines';
import { plainFigure } from './plain-figure';
import type { ProductionPorts } from './ports';
import { requirePort } from './refusal';

type PackedItem = Parameters<typeof comparePackingUse>[1][number];

function linkOf({
  linkAttributeKey: attributeKey,
  linkRule: rule,
}: OrderLineRow): PackedItem['link'] {
  if (attributeKey === null) {
    return null;
  }
  if (rule !== 'multiply' && rule !== 'divide') {
    throw new Error(`A linked line has the rule ${rule}.`);
  }
  return { attributeKey, rule };
}

/** Each packed item that was filled from the lot, with the lines of its recipe that take the bulk. */
function packedItemsOf(
  { pieces }: PackedLot<OrderOutputRow>,
  bulkLines: readonly OrderLineRow[],
  attributes: ReadonlyMap<string, Quantity>,
): PackedItem[] {
  return pieces.flatMap(({ output, count }) =>
    bulkLines
      .filter(({ packedOutputNumber }) => packedOutputNumber === output.outputNumber)
      .map((line) => {
        const link = linkOf(line);
        return {
          exact: { value: plainFigure(line.exactValue), unit: line.exactUnit },
          expectedPieces: output.expectedValue,
          link,
          pieces: count,
          linkValue: link === null ? null : (attributes.get(link.attributeKey) ?? null),
        };
      }),
  );
}

/** The outputs of an order, and every movement posted for it. */
export interface PostedOrder {
  readonly order: OrderRow;
  readonly outputs: readonly OrderOutputRow[];
  readonly movements: readonly PostedMovement[];
}

const isPacked = ({ role }: OrderOutputRow) => role === 'packed';

/** What packing used of each bulk lot, for a caller that has read the movements of the order. */
export async function packingUseFromMovements(
  tx: AppDatabase,
  ports: ProductionPorts,
  { order, outputs, movements }: PostedOrder,
): Promise<ProductionOrderPackingUse[]> {
  const packedOutputs = outputs.filter(isPacked);
  const packedLots = packedByLot(movements, order, packedOutputs);
  if (packedLots.length === 0) {
    return [];
  }
  const bulkLines = (await orderLinesOf(tx, order.id)).filter((line) => takesBulk(line, order));
  const { items } = await lookUpItems(tx, ports, [order]);
  const item = items.get(order.itemId);
  if (item === undefined) {
    throw new Error(`The host's lookup does not know item ${order.itemId}.`);
  }
  const lotIds = packedLots.flatMap(({ lotId }) => lotId ?? []);
  const lots = await requirePort(ports.describeLots, 'describeLots')(tx, lotIds);
  return packedLots.map((packed) => {
    const lot = packed.lotId === null ? null : requireLot(lots, packed.lotId);
    const { baseUnit, baseDecimals } = item;
    return comparePackingUse(
      {
        bulkLot: lot && { id: lot.id, code: lot.code },
        baseUnit,
        baseDecimals,
        consumed: packed.consumed,
      },
      packedItemsOf(packed, bulkLines, lot?.attributes ?? new Map()),
    );
  });
}

/**
 * What packing used of each bulk lot on the whole order so far, against what the recipes expect
 * (ADR-0039 D6). Worked out from the movements of the order; nothing is stored or posted.
 */
export async function packingUseOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  order: OrderRow,
): Promise<ProductionOrderPackingUse[]> {
  const outputs = await orderOutputsOf(tx, order.id);
  if (!outputs.some(isPacked)) {
    return [];
  }
  return packingUseFromMovements(tx, ports, {
    order,
    outputs,
    movements: await movementsOfOrder(tx, ports, order),
  });
}
