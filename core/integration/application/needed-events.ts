import type { AppDatabase } from '@loomtiq/db';
import { intakeStartMs } from '../domain/intake-plan';
import { findConnections, findFlows } from '../infra/connection-queries';
import { findEventIdsWithOpenDelivery } from '../infra/delivery-queue-queries';
import { findIntakeCursors } from '../infra/intake-cursor-repository';
import type { OutboxEvent } from './ports';

type StoredEvent = Pick<OutboxEvent, 'eventId' | 'branchId' | 'occurredAt'>;

/** A connection, and the instant from which its next intake pass reads. Null when no flow is on or paused. */
interface NextIntake {
  readonly connectionId: string;
  readonly branchId: string;
  readonly startMs: number | null;
}

async function nextIntakes(
  tx: AppDatabase,
  branchIds: ReadonlySet<string>,
): Promise<readonly NextIntake[]> {
  const connections = (await findConnections(tx)).filter(({ branchId }) => branchIds.has(branchId));
  const connectionIds = connections.map(({ id }) => id);
  const flows = await findFlows(tx, connectionIds);
  const cursors = await findIntakeCursors(tx, connectionIds);
  return connections.map(({ id, branchId }) => ({
    connectionId: id,
    branchId,
    startMs: intakeStartMs(
      flows.filter(({ connectionId }) => connectionId === id),
      cursors.find(({ connectionId }) => connectionId === id)?.readUpTo ?? null,
    ),
  }));
}

/**
 * Which of these outbox events a connection still needs: its next intake pass reads the event, or a
 * delivery made from it is not finished. The others can be deleted for good, because intake never
 * goes back and a finished delivery is never sent again. The caller must see every branch of the
 * events, or a connection it cannot see is not asked.
 */
export async function readNeededEventIds(
  tx: AppDatabase,
  events: readonly StoredEvent[],
): Promise<ReadonlySet<string>> {
  // The deliveries are read last. Intake stores a delivery and moves its cursor together, so the
  // other way round it could do both in between, and the event would look read and finished.
  const intakes = await nextIntakes(tx, new Set(events.map(({ branchId }) => branchId)));
  const stillToRead = events.filter(({ branchId, occurredAt }) =>
    intakes.some(
      (intake) =>
        intake.branchId === branchId &&
        intake.startMs !== null &&
        occurredAt.getTime() >= intake.startMs,
    ),
  );
  const withOpenDelivery = await findEventIdsWithOpenDelivery(tx, {
    connectionIds: intakes.map(({ connectionId }) => connectionId),
    eventIds: events.map(({ eventId }) => eventId),
  });
  return new Set([...stillToRead.map(({ eventId }) => eventId), ...withOpenDelivery]);
}
