import type { DispenseCommand, IssueAgainstRequestCommand } from '@loomtiq/contracts';
import type { Quantity } from '@loomtiq/quantity';
import { deriveCommandId, type CommandSession } from '@loomtiq/write';
import { splitOverHolds } from '../domain';
import type { OrderLineRow, OrderRow } from '../infra/order-repository';
import { documentOf } from './held-order';
import type { HandlingUnitRecord, HeldRequest, ProductionPorts, StockRecord } from './ports';
import { changedMeanwhile, requirePort } from './refusal';

type DispenseSession = CommandSession<DispenseCommand>;

interface IssueOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

export interface StockToIssue {
  readonly order: OrderRow;
  /** The material request of the order, held. */
  readonly request: HeldRequest | null;
  readonly line: OrderLineRow;
  readonly stock: StockRecord;
  /** In the base unit of the line. */
  readonly quantity: Quantity;
}

/** One movement that an issue posted: from which stock key to which. */
interface Issued {
  readonly movementId: string;
  readonly lines: readonly { readonly fromStockKeyId: string; readonly toStockKeyId: string }[];
}

/** What every issue of this dispensing says alike. `step` gives each its own id, the same on a retry. */
function envelopeOf({ input }: DispenseSession, step: string) {
  const { commandId, businessDate, device, note } = input;
  return { commandId: deriveCommandId(commandId, step), businessDate, device, note };
}

/** Every lock that the issue and the consumption need, taken before the first of them posts. */
async function lockStock(
  { tx, stamp }: DispenseSession,
  { branchId, ports }: IssueOptions,
  { order, stock }: StockToIssue,
): Promise<void> {
  const { productionPlaceId: toLocationId, materialRequestId } = order;
  const { id: stockKeyId, handlingUnitId } = stock;
  await requirePort(ports.lockStockToProduce, 'lockStockToProduce')(
    { tx, stamp },
    {
      branchId,
      materialRequestId,
      moved: handlingUnitId === null ? [{ stockKeyId, toLocationId }] : [],
      movedUnits: handlingUnitId === null ? [] : [{ handlingUnitId, toLocationId }],
      consumedKeyIds: [],
      produced: [],
    },
  );
}

/**
 * What the request of the order holds of this stock. An extra line draws nothing from it: the request
 * asked for the lines of the recipe, and would be filled before they have their material.
 */
async function holdsOfStock(
  { tx }: DispenseSession,
  { branchId, ports }: IssueOptions,
  { request, line, stock }: StockToIssue,
) {
  if (!request?.isOpen || line.isExtra) {
    return [];
  }
  const readHolds = requirePort(ports.readRequestHolds, 'readRequestHolds');
  const { materialRequestId } = request;
  const holds = await readHolds(tx, { materialRequestId, branchId });
  return holds.filter(({ stockKeyId }) => stockKeyId === stock.id);
}

async function issueHeld(
  session: DispenseSession,
  { branchId, ports }: IssueOptions,
  { request, lines }: Pick<StockToIssue, 'request'> & Pick<IssueAgainstRequestCommand, 'lines'>,
): Promise<Issued> {
  if (request === null) {
    throw new Error('An order without a material request has no stock held for it.');
  }
  const { materialRequestId } = request;
  const { executeNested } = session;
  return requirePort(
    ports.issueAgainstRequest,
    'issueAgainstRequest',
  )({
    executeNested,
    branchId,
    command: { ...envelopeOf(session, 'issue_held'), materialRequestId, lines },
  });
}

async function issueToOrder(
  session: DispenseSession,
  { branchId, ports }: IssueOptions,
  { order, stock, quantity }: Pick<StockToIssue, 'order' | 'stock' | 'quantity'>,
): Promise<Issued> {
  const { executeNested } = session;
  return requirePort(
    ports.issueToProduction,
    'issueToProduction',
  )({
    executeNested,
    branchId,
    command: {
      ...envelopeOf(session, 'issue_to_order'),
      sourceDocument: documentOf(order),
      lines: [{ stockKeyId: stock.id, quantity, toLocationId: order.productionPlaceId }],
    },
  });
}

/** Against the request as far as it holds this stock for the line, and the rest straight to the order. */
async function issueLoose(
  session: DispenseSession,
  options: IssueOptions,
  toIssue: StockToIssue,
): Promise<Issued[]> {
  const { order, request, stock, quantity } = toIssue;
  const { held, notHeld } = splitOverHolds(quantity, await holdsOfStock(session, options, toIssue));
  const partCount = held.length + (notHeld === null ? 0 : 1);
  // Inventory judges the decimals of what was typed, so an issue of all of it says it as it was typed.
  const asTyped = (part: Quantity) => (partCount === 1 ? session.input.quantity : part);
  const posted: Issued[] = [];
  if (held.length > 0) {
    const lines = held.map((hold) => ({ ...hold, quantity: asTyped(hold.quantity) }));
    posted.push(await issueHeld(session, options, { request, lines }));
  }
  if (notHeld !== null) {
    const rest = { order, stock, quantity: asTyped(notHeld) };
    posted.push(await issueToOrder(session, options, rest));
  }
  return posted;
}

/** The unit as it is now that it is locked. Somebody may have moved or emptied it since the stock was looked up. */
async function lockedUnit(
  { tx }: DispenseSession,
  { ports }: IssueOptions,
  { stock, handlingUnitId }: { readonly stock: StockRecord; readonly handlingUnitId: string },
): Promise<HandlingUnitRecord> {
  const lookup = requirePort(ports.lookupHandlingUnits, 'lookupHandlingUnits');
  const unit = (await lookup(tx, [handlingUnitId])).get(handlingUnitId);
  if (!unit?.stockKeyIds.includes(stock.id)) {
    throw changedMeanwhile();
  }
  return unit;
}

/**
 * The whole handling unit, against the request while that still asks for this item. Inventory holds
 * no unit for a request, so what is held cannot decide. An extra line is not what the request asked
 * for, and a unit with other stock in it does not fit one line of the request.
 */
async function issueUnit(
  session: DispenseSession,
  options: IssueOptions,
  { order, request, line, stock, handlingUnitId }: StockToIssue & { handlingUnitId: string },
): Promise<Issued> {
  const { branchId, ports } = options;
  const { executeNested } = session;
  const envelope = envelopeOf(session, 'issue_unit');
  const { stockKeyIds } = await lockedUnit(session, options, { stock, handlingUnitId });
  const requestLine = request?.linesToIssue.find(
    ({ itemId, variantId }) => itemId === line.itemId && variantId === line.variantId,
  );
  if (request && requestLine && !line.isExtra && stockKeyIds.length === 1) {
    const { materialRequestId } = request;
    const issue = requirePort(ports.issueUnitsAgainstRequest, 'issueUnitsAgainstRequest');
    const lines = [{ requestLineId: requestLine.id, handlingUnitId }];
    return issue({ executeNested, branchId, command: { ...envelope, materialRequestId, lines } });
  }
  const issue = requirePort(ports.issueHandlingUnitsToProduction, 'issueHandlingUnitsToProduction');
  const lines = [{ handlingUnitId, toLocationId: order.productionPlaceId }];
  const sourceDocument = documentOf(order);
  return issue({ executeNested, branchId, command: { ...envelope, sourceDocument, lines } });
}

/**
 * Issues stock that is still in the store to the production place of the order (ADR-0039 D5): loose
 * stock as much as is dispensed, a handling unit whole. Gives the stock key it has there, and the
 * movements in the order they were posted.
 */
export async function issueForDispensing(
  session: DispenseSession,
  options: IssueOptions,
  toIssue: StockToIssue,
): Promise<{ stockKeyId: string; movementIds: string[] }> {
  const { id, handlingUnitId } = toIssue.stock;
  await lockStock(session, options, toIssue);
  const posted =
    handlingUnitId === null
      ? await issueLoose(session, options, toIssue)
      : [await issueUnit(session, options, { ...toIssue, handlingUnitId })];
  // Every issue brings the same stock to the same place, so they all name one key there.
  const moved = posted
    .flatMap(({ lines }) => lines)
    .find(({ fromStockKeyId }) => fromStockKeyId === id);
  if (moved === undefined) {
    throw new Error(`The issue for order ${toIssue.order.id} did not move stock ${id}.`);
  }
  return {
    stockKeyId: moved.toStockKeyId,
    movementIds: posted.map(({ movementId }) => movementId),
  };
}
