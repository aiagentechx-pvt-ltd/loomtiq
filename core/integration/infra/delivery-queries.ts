import { and, asc, desc, eq, gt, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  errorQueueStatuses,
  type DeliveriesQuery,
  type DeliveryStatus,
  type IntegrationBacklog,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { delivery, deliveryAttempt, run } from './delivery-schema';
import type { AttemptRow } from './delivery-attempt-repository';
import type { DeliveryRow } from './delivery-repository';
import type { RunRow } from './run-repository';
import { connection } from './schema';

/** What the list shows. It leaves the record out, because that can be large. */
const listed = {
  id: delivery.id,
  connectionId: delivery.connectionId,
  connectionName: connection.name,
  flowKey: delivery.flowKey,
  sourceMovementId: delivery.sourceMovementId,
  documentCode: delivery.documentCode,
  businessDate: delivery.businessDate,
  status: delivery.status,
  errorClass: delivery.errorClass,
  errorMessage: delivery.errorMessage,
  dataTries: delivery.dataTries,
  transientFailures: delivery.transientFailures,
  attemptCount: delivery.attemptCount,
  createdAt: delivery.createdAt,
  nextAttemptAt: delivery.nextAttemptAt,
  lastAttemptAt: deliveryAttempt.finishedAt,
};

/** A delivery of the list, with the name of its connection and the end of its last attempt. */
export type ListedDelivery = Pick<
  DeliveryRow,
  Exclude<keyof typeof listed, 'connectionName' | 'lastAttemptAt'>
> & { readonly connectionName: string; readonly lastAttemptAt: Date | null };

const isLastAttempt = and(
  eq(deliveryAttempt.tenantId, delivery.tenantId),
  eq(deliveryAttempt.deliveryId, delivery.id),
  eq(deliveryAttempt.attemptNumber, delivery.attemptCount),
);

type DeliveryFilter = Pick<DeliveriesQuery, 'connectionId' | 'flowKey'>;

const matches = ({ connectionId, flowKey }: DeliveryFilter, statuses: readonly DeliveryStatus[]) =>
  and(
    connectionId === undefined ? undefined : eq(delivery.connectionId, connectionId),
    flowKey === undefined ? undefined : eq(delivery.flowKey, flowKey),
    inArray(delivery.status, [...statuses]),
  );

/** The deliveries in these statuses, oldest first, after the place where the last page ended. */
export function pageDeliveries(
  tx: AppDatabase,
  page: DeliveryFilter & {
    readonly statuses: readonly DeliveryStatus[];
    readonly after: { readonly queuedAt: Date; readonly deliveryId: string } | null;
    readonly limit: number;
  },
): Promise<ListedDelivery[]> {
  const { after } = page;
  const isAfter =
    after === null
      ? undefined
      : or(
          gt(delivery.createdAt, after.queuedAt),
          and(eq(delivery.createdAt, after.queuedAt), gt(delivery.id, after.deliveryId)),
        );
  return tx
    .select(listed)
    .from(delivery)
    .innerJoin(connection, eq(connection.id, delivery.connectionId))
    .leftJoin(deliveryAttempt, isLastAttempt)
    .where(and(matches(page, page.statuses), isAfter))
    .orderBy(asc(delivery.createdAt), asc(delivery.id))
    .limit(page.limit);
}

/** How many deliveries need a person. */
export const countErrorQueue = (tx: AppDatabase, filter: DeliveryFilter): Promise<number> =>
  tx.$count(delivery, matches(filter, errorQueueStatuses));

/** On their way: the worker sends them without a person. */
const PENDING_STATUSES = ['queued', 'sending', 'waiting'] as const;

const countWhere = (condition: SQL) =>
  sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

/** The deliveries of a branch that are on their way or need a person, and how many are old. */
export async function countBacklog(
  tx: AppDatabase,
  { branchId, oldBefore }: { readonly branchId: string; readonly oldBefore: Date },
): Promise<IntegrationBacklog> {
  const [counts] = await tx
    .select({
      pending: countWhere(inArray(delivery.status, PENDING_STATUSES)),
      failed: countWhere(inArray(delivery.status, errorQueueStatuses)),
      olderThanOneDay: countWhere(lt(delivery.createdAt, oldBefore)),
    })
    .from(delivery)
    .where(
      and(
        eq(delivery.branchId, branchId),
        inArray(delivery.status, [...PENDING_STATUSES, ...errorQueueStatuses]),
      ),
    );
  return counts ?? { pending: 0, failed: 0, olderThanOneDay: 0 };
}

/** A delivery with everything it holds, and the name of its connection. */
export async function findDelivery(
  tx: AppDatabase,
  deliveryId: string,
): Promise<(DeliveryRow & { readonly connectionName: string }) | undefined> {
  const [found] = await tx
    .select({ row: delivery, connectionName: connection.name })
    .from(delivery)
    .innerJoin(connection, eq(connection.id, delivery.connectionId))
    .where(eq(delivery.id, deliveryId));
  return found && { ...found.row, connectionName: found.connectionName };
}

/** The attempts of a delivery, first to last. */
export function findAttempts(tx: AppDatabase, deliveryId: string): Promise<AttemptRow[]> {
  return tx
    .select()
    .from(deliveryAttempt)
    .where(eq(deliveryAttempt.deliveryId, deliveryId))
    .orderBy(asc(deliveryAttempt.attemptNumber));
}

/** The runs that started since an instant, newest first. */
export function findRuns(
  tx: AppDatabase,
  wanted: {
    readonly connectionId: string | undefined;
    readonly since: Date;
    readonly limit: number;
  },
): Promise<{ run: RunRow; connectionName: string }[]> {
  const { connectionId, since, limit } = wanted;
  return tx
    .select({ run, connectionName: connection.name })
    .from(run)
    .innerJoin(connection, eq(connection.id, run.connectionId))
    .where(
      and(
        gte(run.startedAt, since),
        connectionId === undefined ? undefined : eq(run.connectionId, connectionId),
      ),
    )
    .orderBy(desc(run.startedAt), desc(run.id))
    .limit(limit);
}
