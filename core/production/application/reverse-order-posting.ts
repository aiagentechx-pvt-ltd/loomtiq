import { permissionKey } from '@loomtiq/auth';
import {
  productionFloorErrors,
  reverseOrderPostingCommandSchema,
  reverseOrderPostingResultSchema,
  type ReverseOrderPostingCommand,
  type ReverseOrderPostingResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  deriveCommandId,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import {
  isIssue,
  judgePosting,
  producedLinesOf,
  withMovesAsIssues,
  type PostedMovement,
} from '../domain';
import { orderEdit } from '../domain/permissions';
import {
  dispensingsOfMovement,
  insertDispensings,
  type DispensingRow,
} from '../infra/dispensing-repository';
import {
  moveOrder,
  orderLinesOf,
  reopenOrderLines,
  type OrderRow,
} from '../infra/order-repository';
import { auditedUpdate } from './audited-row';
import {
  documentOf,
  holdOrderWithRequest,
  movementsOfOrderAndRequest,
  movementsOfOrder,
  ORDER_FIELD,
  statusOf,
} from './held-order';
import { assertLeft } from './leftover-check';
import { auditedDispensing, auditedReversal } from './order-audit';
import type { ProductionPorts } from './ports';
import { storedId } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort, showRefusalAt } from './refusal';

const MOVEMENT_FIELD = 'movementId';
const HELD = 'quality_hold';
const LINE_FIELDS = /^lines\b/;

interface ReverseOrderPostingOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type ReverseSession = CommandSession<ReverseOrderPostingCommand>;

interface PostingToReverse {
  readonly order: OrderRow;
  readonly posting: PostedMovement;
}

/** What the material request brought names the request, not the order. It goes back as a leftover. */
async function takePosting(
  { tx, input }: ReverseSession,
  { branchId, ports }: ReverseOrderPostingOptions,
): Promise<PostingToReverse> {
  const { orderId } = input;
  const { order } = await holdOrderWithRequest(tx, { orderId, branchId, ports }, ORDER_FIELD);
  const judged = judgePosting(statusOf(order), 'correction');
  if (judged.kind === 'refused') {
    throw new ProductionRefusal(judged.refusal, ORDER_FIELD, judged.detail);
  }
  const movementId = storedId(input.movementId);
  const posting = (await movementsOfOrder(tx, ports, order)).find(
    (posted) => posted.movementId === movementId,
  );
  if (posting === undefined) {
    throw new ProductionRefusal(
      productionFloorErrors.postingNotOfOrder,
      MOVEMENT_FIELD,
      movementId,
    );
  }
  return { order, posting };
}

/** Quality would go on with an inspection of stock that was never made. Checked once the stock is locked. */
async function assertNotUnderInspection(
  { tx }: ReverseSession,
  { branchId, ports }: ReverseOrderPostingOptions,
  { lines, movementId }: PostedMovement,
): Promise<void> {
  const stockKeyIds = lines
    .filter(({ effect }) => effect === 'produced')
    .map(({ stockKeyId }) => stockKeyId);
  if (stockKeyIds.length === 0) {
    return;
  }
  const readKeys = requirePort(ports.stockKeysUnderInspection, 'stockKeysUnderInspection');
  const underInspection = await readKeys(tx, { branchId, stockKeyIds });
  if (underInspection.size > 0) {
    const { outputUnderInspection } = productionFloorErrors;
    throw new ProductionRefusal(outputUnderInspection, MOVEMENT_FIELD, movementId);
  }
}

/**
 * What the posting brought to the production place goes back only as far as it was not used.
 * Inventory would take other stock of the lot that lies there. `movements` are those before the
 * reversal, which this comes after: inventory says it better when the posting was reversed already.
 */
function assertNotUsed(movements: readonly PostedMovement[], movementId: string): void {
  const counted = withMovesAsIssues(movements);
  const brought = counted.find((posted) => posted.movementId === movementId && isIssue(posted));
  if (brought !== undefined) {
    assertLeft(counted, brought.lines, MOVEMENT_FIELD);
  }
}

/**
 * The stock keys that the posting filled with output on hold. A key never changes its status. One
 * that is empty now is not known, and counts: another order may fill it before the stock is locked.
 */
async function heldKeysOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  posting: PostedMovement,
): Promise<string[]> {
  const stockKeyIds = producedLinesOf([posting]).map(({ stockKeyId }) => stockKeyId);
  if (stockKeyIds.length === 0) {
    return [];
  }
  const stock = await requirePort(ports.lookupStock, 'lookupStock')(tx, stockKeyIds);
  return stockKeyIds.filter((id) => (stock.get(id)?.status ?? HELD) === HELD);
}

/**
 * Reports of a lot at one place are held under one stock key, also those of two orders that pack
 * from one lot of bulk. When quality has decided about one of them, or it was moved, inventory
 * would take the stock of another instead, which would then wait for no inspection. Checked once
 * the reversal has locked the stock, so that no decision comes in between.
 */
async function assertNothingTaken(
  tx: AppDatabase,
  ports: ProductionPorts,
  heldKeyIds: readonly string[],
): Promise<void> {
  if (heldKeyIds.length === 0) {
    return;
  }
  const readTaken = requirePort(ports.stockKeysTakenFrom, 'stockKeysTakenFrom');
  if ((await readTaken(tx, heldKeyIds)).size > 0) {
    refuseField(
      MOVEMENT_FIELD,
      'Quality has decided about output of this lot, or some of it was taken away, so what is held is no longer what was reported.',
    );
  }
}

/** Inventory posts the mirror of the movement. It refuses one that was reversed, and stock that is gone. */
async function postReversal(
  { input, executeNested }: ReverseSession,
  { branchId, ports }: ReverseOrderPostingOptions,
  { order, posting }: PostingToReverse,
): Promise<string> {
  const { commandId, businessDate, device, note, reasonCode } = input;
  const reverse = requirePort(ports.reverseDocumentMovement, 'reverseDocumentMovement');
  const { movementId } = await reverse({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(commandId, 'reverse_document_movement'),
      businessDate,
      device,
      note,
      movementId: posting.movementId,
      reasonCode,
      sourceDocument: documentOf(order),
    },
  }).catch((error: unknown) =>
    // The request has no lines, so what inventory says about one is about the movement.
    showRefusalAt(error, (field) => (LINE_FIELDS.test(field) ? MOVEMENT_FIELD : field)),
  );
  return movementId;
}

/** Takes what the movement consumed off the lines of the order. The dispensings stay as they are. */
async function reverseDispensings(
  { tx, actor, stamp }: ReverseSession,
  { order, posting }: PostingToReverse,
  reversalId: string,
): Promise<DispensingRow[]> {
  const dispensed = await dispensingsOfMovement(tx, order, posting.movementId);
  return insertDispensings(
    tx,
    stamp,
    dispensed.map((dispensing) => ({
      line: {
        id: dispensing.orderLineId,
        orderId: dispensing.orderId,
        branchId: dispensing.branchId,
      },
      stockKeyId: dispensing.stockKeyId,
      lotId: dispensing.lotId,
      quantityValue: dispensing.quantityValue,
      quantityUnit: dispensing.quantityUnit,
      reversesId: dispensing.id,
      movementId: reversalId,
      createdByName: actor.label,
    })),
  );
}

/**
 * Opens the finished lines whose dispensings were reversed, so each is judged again when it is
 * finished (ADR-0039, its amendment). A completed order takes no dispensing, so a line opened there could never
 * be finished: it stays as it is, and the shortage shows in the variances before the close.
 */
async function reopenFinishedLines(
  { tx, stamp }: ReverseSession,
  order: OrderRow,
  reversals: readonly DispensingRow[],
): Promise<AuditedRow[]> {
  if (statusOf(order) !== 'in_progress') {
    return [];
  }
  const reversedLineIds = new Set(reversals.map(({ orderLineId }) => orderLineId));
  const finishedLines = (await orderLinesOf(tx, order.id)).filter(
    ({ id, finishedAt }) => finishedAt !== null && reversedLineIds.has(id),
  );
  if (finishedLines.length === 0) {
    return [];
  }
  const finishedLineIds = finishedLines.map(({ id }) => id);
  await reopenOrderLines(tx, finishedLineIds, stamp);
  return finishedLines.map(({ id, branchId, finishedByName }) =>
    auditedUpdate(
      { entity: 'production_order_line', entityId: id, branchId },
      { finished_by_name: finishedByName },
      { finished_by_name: null },
    ),
  );
}

/** Undoes one posting of an order with a second one that names it (ADR-0039 D4). */
export function reverseOrderPostingCommand(
  options: ReverseOrderPostingOptions,
): CommandDefinition<ReverseOrderPostingCommand, ReverseOrderPostingResult> {
  return {
    module: 'production',
    name: 'reverse_order_posting',
    permission: { kind: 'catalogue', key: permissionKey(orderEdit) },
    schema: reverseOrderPostingCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: reverseOrderPostingResultSchema,
    handle: async (session) => {
      const { tx, input, actor, stamp } = session;
      const { commandId, reasonCode } = input;
      const { order, posting } = await takePosting(session, options);
      const movementsBefore = await movementsOfOrderAndRequest(tx, options.ports, order);
      const heldKeyIds = await heldKeysOf(tx, options.ports, posting);
      const reversalId = await postReversal(session, options, { order, posting });
      await assertNotUnderInspection(session, options, posting);
      assertNotUsed(movementsBefore, posting.movementId);
      await assertNothingTaken(tx, options.ports, heldKeyIds);
      const reversals = await reverseDispensings(session, { order, posting }, reversalId);
      const reopenedLines = await reopenFinishedLines(session, order, reversals);
      const status = statusOf(order);
      // The order keeps its status and gets a new version, so nobody closes it on figures read before.
      await moveOrder(tx, order, {
        toStatus: status,
        reason: 'posting_reversed',
        reasonCode,
        movementId: posting.movementId,
        createdByName: actor.label,
        stamp,
      });
      return {
        result: { commandId, orderId: order.id, status, movementIds: [reversalId] },
        auditedRows: [
          auditedReversal(order, { movementId: posting.movementId, reversalId, reasonCode }),
          ...reversals.map(auditedDispensing),
          ...reopenedLines,
        ],
      };
    },
  };
}
