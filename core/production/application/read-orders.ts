import {
  productionOrderErrors,
  productionOrderListQuerySchema,
  productionOrderPageSchema,
  productionOrderSchema,
  type ProductionOrder,
  type ProductionOrderPage,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { FinalFigures } from '../domain';
import { finalFiguresSchema } from '../domain/final-figures';
import {
  holdOrderToRead,
  pageOrders,
  statusEventsOf,
  type StatusEventRow,
} from '../infra/order-queries';
import { orderLinesOf, orderOutputsOf, type OrderRow } from '../infra/order-repository';
import { holdVersionWithRecipe } from '../infra/recipe-queries';
import type { RecipeVersionRow } from '../infra/recipe-repository';
import { documentOf, movementsOfOrder, ORDER_FIELD } from './held-order';
import { lookUpItems, namesIn } from './item-lookup';
import { lineJudgeOf } from './judged-line';
import { figuresOf, outputFiguresOf } from './order-figures';
import { previewOf } from './order-preview';
import {
  eventView,
  lineView,
  orderFieldsOf,
  outputView,
  postingViews,
  previewLineView,
  residueOf,
} from './order-view';
import { lastIdOf, pageTokenOf } from './page-token';
import type { ProductionPorts } from './ports';
import { parseRequest, readInScope, type ProductionReader } from './reader';
import { itemIn } from './recipe-copy';
import { ProductionRefusal, requirePort } from './refusal';

/** Who reads, at the branch they work in. */
interface BranchReader {
  readonly reader: ProductionReader;
  readonly branchId: string;
}

/** One page of the orders of a branch. A business date is shown as it is stored. */
export async function readOrders(
  { reader, branchId }: BranchReader,
  query: unknown,
): Promise<ProductionOrderPage> {
  const { pageSize, pageToken, ...filters } = parseRequest(productionOrderListQuerySchema, query);
  const olderThan = lastIdOf(pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageOrders(tx, { ...filters, branchId, olderThan, limit: pageSize + 1 });
    const page = found.slice(0, pageSize);
    const nameOf = namesIn(await lookUpItems(tx, reader.ports, page));
    const last = page.at(-1);
    return productionOrderPageSchema.parse({
      rows: page.map((order) => orderFieldsOf(order, nameOf)),
      nextPageToken: found.length > pageSize && last ? pageTokenOf(last.id) : null,
    });
  });
}

interface OrderToShow {
  readonly order: OrderRow;
  readonly version: RecipeVersionRow;
  readonly history: readonly StatusEventRow[];
}

/** The parts of an order whose recipe is not copied yet, as a release would copy them now. */
async function draftPartsOf(tx: AppDatabase, ports: ProductionPorts, shown: OrderToShow) {
  const preview = await previewOf(tx, ports, shown);
  const { lines, outputs, unplacedResidue } = preview;
  const named = await lookUpItems(tx, ports, [shown.order, ...lines, ...outputs]);
  const nameOf = namesIn(named);
  const figures = outputFiguresOf(outputs, []);
  return {
    ...orderFieldsOf(shown.order, nameOf),
    lines: lines.map((line) =>
      previewLineView(line, itemIn(named.items, line.itemId).baseDecimals, nameOf),
    ),
    residue:
      unplacedResidue === null
        ? residueOf(lines)
        : { quantity: unplacedResidue.quantity, lineNo: unplacedResidue.lineNumber },
    outputs: outputs.map((output) => outputView(output, figures, nameOf)),
    packingUse: [],
    postings: [],
  };
}

/** What was stored at the close. Before that it is worked out, because a correction can still change it. */
function storedFiguresOf(history: readonly StatusEventRow[]): FinalFigures | null {
  const closed = history.find(({ toStatus }) => toStatus === 'closed');
  return closed === undefined ? null : finalFiguresSchema.parse(closed.finalFigures);
}

/** The parts of an order that has its own copy of the recipe. */
async function releasedPartsOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  { order, history }: OrderToShow,
) {
  const lines = await orderLinesOf(tx, order.id);
  const outputs = await orderOutputsOf(tx, order.id);
  const named = await lookUpItems(tx, ports, [order, ...lines, ...outputs]);
  const nameOf = namesIn(named);
  const judge = await lineJudgeOf(tx, lines, named.items);
  const figures =
    storedFiguresOf(history) ??
    (await figuresOf(tx, ports, {
      order,
      outputs,
      movements: await movementsOfOrder(tx, ports, order),
    }));
  const readPostings = requirePort(ports.readOrderPostings, 'readOrderPostings');
  return {
    ...orderFieldsOf(order, nameOf),
    lines: lines.map((line) => lineView(line, judge(line), nameOf)),
    residue: residueOf(lines),
    outputs: outputs.map((output) => outputView(output, figures.outputs, nameOf)),
    packingUse: figures.packingUse,
    postings: postingViews(await readPostings(tx, documentOf(order))),
  };
}

async function requestOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  { id: orderId, materialRequestId }: OrderRow,
) {
  if (materialRequestId === null) {
    return null;
  }
  const read = requirePort(ports.materialRequestNumber, 'materialRequestNumber');
  const number = await read(tx, materialRequestId);
  if (number === null) {
    throw new Error(
      `Order ${orderId} names material request ${materialRequestId}, which is not there.`,
    );
  }
  return { id: materialRequestId, number };
}

async function placeOf(tx: AppDatabase, ports: ProductionPorts, placeId: string) {
  const places = await requirePort(ports.lookupPlaces, 'lookupPlaces')(tx, [placeId]);
  const place = places.get(placeId);
  if (place === undefined) {
    throw new Error(`The host's lookup does not know place ${placeId}.`);
  }
  return { id: place.id, code: place.code };
}

/**
 * One order with its lines against their limits, its outputs with yield and loss, what was posted for
 * it and its history (ADR-0039 D6). A draft shows what a release would copy now.
 */
export async function readOrder(
  { reader, branchId }: BranchReader,
  params: unknown,
): Promise<ProductionOrder> {
  const { orderId } = parseRequest(productionOrderSchema.pick({ orderId: true }), params);
  const { ports } = reader;
  return readInScope(reader, async (tx) => {
    const order = await holdOrderToRead(tx, { orderId, branchId });
    if (order === null) {
      throw new ProductionRefusal(productionOrderErrors.orderNotFound, ORDER_FIELD, orderId);
    }
    const found = await holdVersionWithRecipe(tx, order.recipeVersionId);
    if (found === null) {
      throw new Error(
        `Order ${order.id} names version ${order.recipeVersionId}, which is not there.`,
      );
    }
    const { version, recipe } = found;
    const history = await statusEventsOf(tx, order.id);
    // An order that was cancelled as a draft has no number, and no copy of its recipe either.
    const readParts = order.number === null ? draftPartsOf : releasedPartsOf;
    const parts = await readParts(tx, ports, { order, version, history });
    return productionOrderSchema.parse({
      ...parts,
      version: order.version,
      productionPlace: await placeOf(tx, ports, order.productionPlaceId),
      recipeVersion: {
        recipeId: recipe.id,
        recipeVersionId: version.id,
        versionNumber: version.versionNumber,
      },
      materialRequest: await requestOf(tx, ports, order),
      history: history.map(eventView),
    });
  });
}
