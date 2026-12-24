import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { executeCommand, type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import { z } from 'zod';
import { orderingKeyOf, planIntake } from '../domain/intake-plan';
import { deliverySendSave } from '../domain/permissions';
import { MS_PER_MINUTE } from '../domain/retry-plan';
import { findFlows } from '../infra/connection-queries';
import type { ConnectionRow, FlowRow } from '../infra/connection-repository';
import {
  findDeliveriesByOrderingKey,
  insertDeliveries,
  type NewDelivery,
} from '../infra/delivery-repository';
import {
  findIntakeCursor,
  saveIntakeCursor,
  type IntakeCursorRow,
} from '../infra/intake-cursor-repository';
import { cursorAudit, newDeliveryAudit } from './connection-audit';
import { lockedAtVersion } from './connections';
import { draftDeliveries, type RecordPorts } from './delivery-drafts';
import type { IntegrationPorts, OutboxEvent } from './ports';
import { connectionInScope } from './read-connections';

/** A posting that commits late has an earlier instant than ones already read, so each pass looks back. */
const OVERLAP_MS = 10 * MS_PER_MINUTE;
/** An event of 500 lines is about 430 KB, so a page stays small. */
const PAGE_EVENTS = 100;
/** The most events the outbox gives at once. One instant has to hold fewer. */
const PAGE_EVENTS_MAX = 500;
/** After an outage a pass stops here, and the next one goes on from its cursor. */
const NEW_EVENTS_MAX = 1_000;
/** How far the cursor may lag behind events that are not for this connection before it is moved. */
const CURSOR_LAG_MS = MS_PER_MINUTE;

type IntakePorts = Pick<IntegrationPorts, 'outboxEvents'> & RecordPorts;

/** What one pass did. */
export interface IntakeCounts {
  /** Events of the branch that are newer than the cursor was when the pass began. */
  readonly read: number;
  /** Those of a type nobody knows, which are not sent. */
  readonly notRouted: number;
  /** Deliveries made, also those with status `error`. */
  readonly deliveriesMade: number;
}

/** Where the next page of a pass starts, and what the pass has read. */
interface PassProgress {
  readonly since: Date;
  /** The cursor when the pass began. Null in the first pass of a connection. */
  readonly newAfter: Date | null;
  /** The ids of the events of the page before. */
  readonly seen: ReadonlySet<string>;
}

interface IntakePage {
  readonly connection: ConnectionRow;
  readonly cursor: IntakeCursorRow | undefined;
  readonly deliveries: readonly NewDelivery[];
  readonly read: number;
  readonly notRouted: number;
  /** The instant of the page's last event. */
  readonly readUpTo: Date;
  /** Null when the outbox holds no more. */
  readonly next: PassProgress | null;
}

/** Where a pass starts: some minutes before the cursor, but never before the first flow was switched on. */
function startOfPass(
  flows: readonly FlowRow[],
  cursor: IntakeCursorRow | undefined,
): PassProgress | null {
  const switchedOn = flows.flatMap(({ state, switchedOnAt }) =>
    state === 'off' || switchedOnAt === null ? [] : [switchedOnAt.getTime()],
  );
  if (switchedOn.length === 0) {
    return null;
  }
  const overlap = cursor ? cursor.readUpTo.getTime() - OVERLAP_MS : 0;
  return {
    since: new Date(Math.max(overlap, Math.min(...switchedOn))),
    newAfter: cursor?.readUpTo ?? null,
    seen: new Set(),
  };
}

/** Pages overlap by one instant, so a page that holds nothing else would come back for ever. */
async function eventsFrom(
  tx: AppDatabase,
  ports: Pick<IntegrationPorts, 'outboxEvents'>,
  since: Date,
): Promise<{ readonly events: readonly OutboxEvent[]; readonly last: boolean }> {
  for (const limit of [PAGE_EVENTS, PAGE_EVENTS_MAX]) {
    const events = await ports.outboxEvents(tx, { since, limit });
    const last = events.length < limit;
    if (last || events.at(-1)?.occurredAt.getTime() !== since.getTime()) {
      return { events, last };
    }
  }
  throw new Error(
    `${PAGE_EVENTS_MAX} or more outbox events were posted at ${since.toISOString()}.`,
  );
}

/** Reads the next page and builds its deliveries. Null when no flow is on, or nothing is left. */
async function readPage(
  tx: AppDatabase,
  ports: IntakePorts,
  pass: { readonly connectionId: string; readonly progress: PassProgress | null },
): Promise<IntakePage | null> {
  const connection = await connectionInScope(tx, pass.connectionId);
  const flows = await findFlows(tx, [connection.id]);
  const cursor = await findIntakeCursor(tx, connection.id);
  const progress = pass.progress ?? startOfPass(flows, cursor);
  if (progress === null) {
    return null;
  }
  const { newAfter, seen } = progress;
  const { events, last } = await eventsFrom(tx, ports, progress.since);
  const lastEvent = events.at(-1);
  if (lastEvent === undefined) {
    return null;
  }
  const ofBranch = events.filter(
    ({ branchId, eventId }) => branchId === connection.branchId && !seen.has(eventId),
  );
  const existing = await findDeliveriesByOrderingKey(tx, {
    connectionId: connection.id,
    orderingKeys: ofBranch.map(({ payload }) => orderingKeyOf(payload)),
  });
  const { taken, notRouted } = planIntake({ events: ofBranch, flows, existing });
  const isNew = ({ occurredAt }: OutboxEvent) => newAfter === null || occurredAt > newAfter;
  return {
    connection,
    cursor,
    deliveries: await draftDeliveries(tx, ports, { branchId: connection.branchId, taken }),
    read: ofBranch.filter(isNew).length,
    notRouted: notRouted.filter(isNew).length,
    readUpTo: lastEvent.occurredAt,
    next: last
      ? null
      : {
          since: lastEvent.occurredAt,
          newAfter,
          seen: new Set(events.map(({ eventId }) => eventId)),
        },
  };
}

/** A pass runs every few seconds, so a page that only moves the cursor a little is not written. */
function hasNews({ cursor, deliveries, read, readUpTo }: IntakePage): boolean {
  const lagMs = cursor ? readUpTo.getTime() - cursor.readUpTo.getTime() : Infinity;
  return deliveries.length > 0 || read > 0 || lagMs > CURSOR_LAG_MS;
}

const queueDeliveriesSchema = z.object({ commandId: z.uuidv7(), connectionId: z.uuid() });
const queueDeliveriesResultSchema = z.object({ deliveriesMade: z.number().int().min(0) });

/**
 * Stores the deliveries of one page and moves the cursor, both or neither. The page was read before
 * the lock, so a connection that changed since then is refused, and the next pass reads it again.
 */
function queueDeliveriesCommand(
  page: IntakePage,
): CommandDefinition<
  z.infer<typeof queueDeliveriesSchema>,
  z.infer<typeof queueDeliveriesResultSchema>
> {
  return {
    module: 'integration',
    name: 'queue_deliveries',
    permission: { kind: 'catalogue', key: permissionKey(deliverySendSave) },
    schema: queueDeliveriesSchema,
    commandId: (input) => input.commandId,
    resultSchema: queueDeliveriesResultSchema,
    handle: async ({ tx, input, stamp }) => {
      const connection = await lockedAtVersion(tx, {
        connectionId: input.connectionId,
        version: page.connection.version,
      });
      const { deliveries } = page;
      const inserted = await insertDeliveries(tx, { connection, deliveries, stamp });
      const before = await findIntakeCursor(tx, connection.id);
      const readUpTo = before && before.readUpTo > page.readUpTo ? before.readUpTo : page.readUpTo;
      const cursorId = await saveIntakeCursor(tx, { connection, found: before, readUpTo, stamp });
      return {
        result: { deliveriesMade: inserted.length },
        auditedRows: [
          cursorAudit(
            { id: cursorId, branchId: connection.branchId },
            { before: before?.readUpTo, after: readUpTo },
          ),
          ...inserted.map(newDeliveryAudit),
        ],
      };
    },
  };
}

/**
 * One pass of intake for a connection: a delivery for every new outbox event that one of its flows
 * takes. Each page is a transaction of its own, and reading an event twice makes one delivery. It
 * calls no adapter. Refused with `connection_changed` when the connection changed before a page was stored:
 * the pages before it stay stored, and the next pass reads the rest.
 */
export async function takeOutboxEvents(
  caller: WriteCaller,
  ports: IntakePorts,
  connectionId: string,
): Promise<IntakeCounts> {
  const counts = { read: 0, notRouted: 0, deliveriesMade: 0 };
  let progress: PassProgress | null = null;
  do {
    const page: IntakePage | null = await withScopedTransaction(
      caller.db,
      caller.auth,
      caller.resolver,
      (tx) => readPage(tx, ports, { connectionId, progress }),
    );
    if (page === null) {
      break;
    }
    if (hasNews(page)) {
      const body = { commandId: uuidv7(), connectionId };
      const written = await executeCommand(caller, queueDeliveriesCommand(page), body);
      counts.deliveriesMade += written.data.deliveriesMade;
    }
    counts.read += page.read;
    counts.notRouted += page.notRouted;
    progress = page.next;
  } while (progress !== null && counts.read < NEW_EVENTS_MAX);
  return counts;
}
