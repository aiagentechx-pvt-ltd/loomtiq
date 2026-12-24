import {
  deliveriesQuerySchema,
  errorQueueStatuses,
  integrationOperationErrors,
  type Attempt,
  type Deliveries,
  type DeliveryDetail,
  type DeliveryRow as DeliveryRowView,
  type ExternalReference,
} from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { z } from 'zod';
import { decodeDeliveryCursor, encodeDeliveryCursor } from '../domain/page-cursor';
import type { AttemptRow } from '../infra/delivery-attempt-repository';
import {
  countErrorQueue,
  findAttempts,
  findDelivery,
  pageDeliveries,
  type ListedDelivery,
} from '../infra/delivery-queries';
import type { DeliveryRow } from '../infra/delivery-repository';
import { parseQuery } from './parse-query';
import type { IntegrationReadCaller } from './read-connections';
import { IntegrationRefusal, invalidRequest } from './refusal';

type DeliveryReader = Omit<IntegrationReadCaller, 'ports'>;

function placeOf(pageToken: string | undefined) {
  if (pageToken === undefined) {
    return null;
  }
  const place = decodeDeliveryCursor(pageToken);
  if (!place) {
    throw invalidRequest([{ field: 'pageToken', message: 'The page token is not valid.' }]);
  }
  return { queuedAt: new Date(place.queuedAt), deliveryId: place.deliveryId };
}

const listedDelivery = (row: ListedDelivery): DeliveryRowView => ({
  deliveryId: row.id,
  connection: { id: row.connectionId, name: row.connectionName },
  flowKey: row.flowKey,
  movementId: row.sourceMovementId,
  documentCode: row.documentCode,
  businessDate: row.businessDate,
  status: row.status,
  errorClass: row.errorClass,
  message: row.errorMessage,
  dataTries: row.dataTries,
  transientFailures: row.transientFailures,
  attemptCount: row.attemptCount,
  queuedAt: row.createdAt.toISOString(),
  lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
  nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
});

/** A page of the deliveries, oldest first: the error queue, unless the query asks for a status. */
export function readDeliveries(caller: DeliveryReader, query: unknown): Promise<Deliveries> {
  const { status, pageSize, pageToken, ...filter } = parseQuery(deliveriesQuerySchema, query);
  const after = placeOf(pageToken);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await pageDeliveries(tx, {
      ...filter,
      statuses: status === undefined ? errorQueueStatuses : [status],
      after,
      limit: pageSize + 1,
    });
    const page = found.slice(0, pageSize);
    const last = page.at(-1);
    return {
      rows: page.map(listedDelivery),
      nextPageToken:
        last && found.length > pageSize
          ? encodeDeliveryCursor({ queuedAt: last.createdAt.toISOString(), deliveryId: last.id })
          : null,
      openCount: await countErrorQueue(tx, filter),
    };
  });
}

function externalReferenceOf(row: DeliveryRow): ExternalReference | null {
  const { externalSystem, externalLines, sandbox } = row;
  if (externalSystem === null || externalLines === null || sandbox === null) {
    return null;
  }
  return {
    system: externalSystem,
    documentNumber: row.externalDocumentNumber,
    year: row.externalYear,
    lines: externalLines,
    unitMappingsVersion: row.unitMappingsVersion,
    sandbox,
  };
}

const attemptOf = (row: AttemptRow): Attempt => ({
  attemptNumber: row.attemptNumber,
  runId: row.runId,
  trigger: row.trigger,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt.toISOString(),
  outcome: row.outcome,
  errorClass: row.errorClass,
  message: row.message,
  sandbox: row.sandbox,
});

function deliveryNotFound(deliveryId: string): IntegrationRefusal {
  return new IntegrationRefusal(integrationOperationErrors.deliveryNotFound, [
    { field: 'deliveryId', detail: deliveryId },
  ]);
}

/** One delivery: what is sent, the answer, who closed it, and every attempt. */
export function readDelivery(caller: DeliveryReader, deliveryId: string): Promise<DeliveryDetail> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    // PostgreSQL would answer an address that is no id with a server error.
    const isId = z.uuid().safeParse(deliveryId).success;
    const found = isId ? await findDelivery(tx, deliveryId) : undefined;
    if (!found) {
      throw deliveryNotFound(deliveryId);
    }
    const attempts = await findAttempts(tx, deliveryId);
    const { closedById, closedByName } = found;
    return {
      ...listedDelivery({ ...found, lastAttemptAt: attempts.at(-1)?.finishedAt ?? null }),
      record: found.record,
      externalReference: externalReferenceOf(found),
      closedBy:
        closedById === null || closedByName === null
          ? null
          : { id: closedById, name: closedByName },
      closeReason: found.closeReason,
      attempts: attempts.map(attemptOf),
    };
  });
}
