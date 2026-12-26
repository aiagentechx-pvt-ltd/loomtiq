import { appendAudit, readOpenAuditSession } from '@loomtiq/audit';
import { productionOrderErrors, type SourceDocument } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { WriteOutcome, WriteStamp } from '@loomtiq/write';
import { judgePosting } from '../domain';
import { lockOrderOfRequest, moveOrder } from '../infra/order-repository';
import { ORDER_DOCUMENT_TYPE, statusOf } from './held-order';
import { ProductionRefusal } from './refusal';

/** Where a refusal points: the store's request names the request, not the order. */
const REQUEST_FIELD = 'materialRequestId';

/** An issue against a material request, as inventory tells it. */
interface RequestIssue {
  readonly materialRequestId: string;
  readonly forDocument: SourceDocument | null;
  readonly movementId: string;
  readonly stamp: WriteStamp;
}

/**
 * Starts the order that a store issues for, wherever the issue is made (ADR-0039 D4). The host wires
 * it to inventory, which calls it in the issue's own transaction and holds the request already. A
 * refusal here rolls the issue back. A request that serves no order is not this module's.
 */
export async function noteRequestIssued(
  tx: AppDatabase,
  { materialRequestId, forDocument, movementId, stamp }: RequestIssue,
): Promise<void> {
  if (forDocument?.type !== ORDER_DOCUMENT_TYPE || !forDocument.id) {
    return;
  }
  const order = await lockOrderOfRequest(tx, { orderId: forDocument.id, materialRequestId });
  if (order === null) {
    const { orderNotFound } = productionOrderErrors;
    throw new ProductionRefusal(orderNotFound, REQUEST_FIELD, forDocument.code);
  }
  const posting = judgePosting(statusOf(order), 'issue');
  if (posting.kind === 'refused') {
    const detail = `${forDocument.code}: ${posting.detail}`;
    throw new ProductionRefusal(posting.refusal, REQUEST_FIELD, detail);
  }
  if (posting.statusAfter === order.status) {
    return;
  }
  // Inventory audits its issue under its own name, so the order is audited here.
  const { actorLabel } = await readOpenAuditSession(tx);
  await moveOrder(tx, order, {
    toStatus: posting.statusAfter,
    reason: 'first_issue',
    movementId,
    createdByName: actorLabel,
    stamp,
  });
  await appendAudit(tx, {
    module: 'production',
    entity: 'production_order',
    entityId: order.id,
    action: 'update',
    branchId: order.branchId,
    fields: [
      { field: 'status', before: order.status, after: posting.statusAfter },
      { field: 'write_outcome', after: 'updated' satisfies WriteOutcome },
    ],
  });
}
