import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  executeCommand,
  type AuditedRow,
  type CommandDefinition,
  type WriteCaller,
} from '@loomtiq/write';
import { z } from 'zod';
import { moduleName } from '../domain/name';
import { outboxEventSave } from '../domain/permissions';
import { findExpiredOutboxEvents, type OutboxEventKey } from '../infra/outbox-queries';
import { deleteOutboxEvents } from '../infra/outbox-repository';

const PAGE_EVENTS = 500;

/** Which event, of which branch, posted when. */
export type ExpiredOutboxEvent = Pick<OutboxEventKey, 'branchId'> & {
  readonly eventId: string;
  readonly occurredAt: Date;
};

export interface OutboxPruning {
  /** Events posted at or after this instant stay. */
  readonly postedBefore: Date;
  /** The most events to delete: a whole number from 1. */
  readonly limit: number;
  /**
   * Which of these events a consumer still has to read, or needs again. An event that it leaves
   * out is deleted for good, so it must never need that event afterwards.
   */
  readonly neededEventIds: (
    tx: AppDatabase,
    events: readonly ExpiredOutboxEvent[],
  ) => Promise<ReadonlySet<string>>;
  /** Ends the pruning after the batch in hand. */
  readonly stop: AbortSignal;
}

export interface OutboxPruningResult {
  readonly deleted: number;
  /** Expired events that stay because they are still needed. */
  readonly kept: number;
  /** The limit left events behind that can go: the next run goes on. False also when `stop` ended the run. */
  readonly stoppedAtLimit: boolean;
}

const pruneSchema = z.object({
  commandId: z.uuidv7(),
  postedBefore: z.iso.datetime(),
  eventIds: z.array(z.uuid()).min(1).max(PAGE_EVENTS),
});
const pruneResultSchema = z.object({ deleted: z.number().int().min(0) });

/** The batch has no row of its own, so its id is the command's. It can span branches. */
function prunedAudit(commandId: string, postedAt: readonly Date[]): AuditedRow {
  const inOrder = postedAt.map((instant) => instant.toISOString()).sort();
  return {
    entity: 'outbox_event',
    entityId: commandId,
    action: 'delete',
    branchId: null,
    // No outcome says deleted, and without one the row would say created.
    outcome: 'updated',
    fields: [
      { field: 'events_deleted', after: postedAt.length },
      { field: 'first_posted_at', after: inOrder.at(0) ?? null },
      { field: 'last_posted_at', after: inOrder.at(-1) ?? null },
    ],
  };
}

/** Another API replica can have deleted some or all of the batch: the audit names what this one did. */
const pruneOutboxEventsCommand: CommandDefinition<
  z.infer<typeof pruneSchema>,
  z.infer<typeof pruneResultSchema>
> = {
  module: moduleName,
  name: 'prune_outbox_events',
  permission: { kind: 'catalogue', key: permissionKey(outboxEventSave) },
  schema: pruneSchema,
  commandId: (input) => input.commandId,
  resultSchema: pruneResultSchema,
  handle: async ({ tx, input }) => {
    const postedAt = await deleteOutboxEvents(tx, {
      eventIds: input.eventIds,
      postedBefore: new Date(input.postedBefore),
    });
    return {
      result: { deleted: postedAt.length },
      auditedRows: [prunedAudit(input.commandId, postedAt)],
    };
  },
};

/** The next page of expired events, and which of them can go. */
async function readPage(
  tx: AppDatabase,
  { postedBefore, neededEventIds }: OutboxPruning,
  after: OutboxEventKey | undefined,
): Promise<{
  readonly events: readonly OutboxEventKey[];
  readonly unneededIds: readonly string[];
}> {
  const events = await findExpiredOutboxEvents(tx, { postedBefore, after, limit: PAGE_EVENTS });
  if (events.length === 0) {
    return { events, unneededIds: [] };
  }
  const needed = await neededEventIds(
    tx,
    events.map(({ id, branchId, createdAt }) => ({ eventId: id, branchId, occurredAt: createdAt })),
  );
  return { events, unneededIds: events.map(({ id }) => id).filter((id) => !needed.has(id)) };
}

/**
 * Deletes the caller's expired outbox events that no consumer needs any more, oldest first, one
 * transaction for each batch. An event that stays does not hold up newer ones. The caller is a
 * system caller that holds only `inventory.outbox-event.save`.
 */
export async function pruneOutboxEvents(
  caller: WriteCaller,
  pruning: OutboxPruning,
): Promise<OutboxPruningResult> {
  const { postedBefore, limit, stop } = pruning;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`The limit of an outbox pruning must be a whole number from 1, not ${limit}.`);
  }
  let deleted = 0;
  let kept = 0;
  let after: OutboxEventKey | undefined;
  do {
    const lastRead = after;
    const { events, unneededIds } = await withScopedTransaction(
      caller.db,
      caller.auth,
      caller.resolver,
      (tx) => readPage(tx, pruning, lastRead),
    );
    const eventIds = unneededIds.slice(0, limit - deleted);
    if (eventIds.length > 0) {
      const body = { commandId: uuidv7(), postedBefore: postedBefore.toISOString(), eventIds };
      deleted += (await executeCommand(caller, pruneOutboxEventsCommand, body)).data.deleted;
    }
    kept += events.length - unneededIds.length;
    if (eventIds.length < unneededIds.length) {
      return { deleted, kept, stoppedAtLimit: true };
    }
    after = events.length < PAGE_EVENTS ? undefined : events.at(-1);
  } while (after !== undefined && !stop.aborted);
  return { deleted, kept, stoppedAtLimit: false };
}
