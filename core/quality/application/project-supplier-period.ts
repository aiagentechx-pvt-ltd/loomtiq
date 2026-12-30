import {
  dispositionPostedEventSchema,
  lotResultRecordedEventSchema,
  qualityEventNames,
  type DispositionPostedEvent,
  type LotResultRecordedEvent,
} from '@loomtiq/contracts';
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
import { supplierPeriodSave } from '../domain/permissions';
import {
  changeOfDecision,
  changeOfResult,
  NO_FIGURES,
  sumOfFigures,
  type SupplierPeriodChange,
} from '../domain/supplier-period';
import {
  findEventsOfRequests,
  findOutboxEventsByIds,
  type OutboxEventRow,
} from '../infra/outbox-repository';
import {
  addSupplierPeriodFigures,
  findNewestProjectedAt,
  findUnprojectedEventIds,
  lockSupplierPeriods,
  markEventsProjected,
  periodKeyText,
} from '../infra/supplier-period-repository';

const PAGE_EVENTS = 200;

/** Events carry the instant their command began, so one can appear after a newer one. No command runs this long. */
const LATE_EVENT_MS = 3_600_000;

const projectSchema = z.object({
  commandId: z.uuidv7(),
  eventIds: z.array(z.uuid()).min(1).max(PAGE_EVENTS),
});
const projectResultSchema = z.object({ projected: z.number().int().min(0) });

interface EventToProject {
  readonly eventId: string;
  readonly branchId: string;
  readonly occurredAt: Date;
  readonly change: SupplierPeriodChange | null;
}

type StoredEvent =
  | { readonly name: 'result'; readonly occurredAt: Date; readonly event: LotResultRecordedEvent }
  | {
      readonly name: 'decision';
      readonly occurredAt: Date;
      readonly event: DispositionPostedEvent;
    };

/** Throws on an event that does not fit its contract: skipping it would lose a lot without a word. */
function parseStored<Event>(schema: z.ZodType<Event>, stored: OutboxEventRow): Event {
  const parsed = schema.safeParse(stored.payload);
  if (!parsed.success) {
    const fields = parsed.error.issues.map(({ path }) => path.join('.')).join(', ');
    throw new Error(
      `The outbox event ${stored.id} (${stored.eventName}) does not fit its contract at ${fields}.`,
      { cause: parsed.error },
    );
  }
  return parsed.data;
}

const parseResult = (stored: OutboxEventRow) => parseStored(lotResultRecordedEventSchema, stored);

function storedEventOf(stored: OutboxEventRow): StoredEvent {
  const { eventName, createdAt: occurredAt } = stored;
  switch (eventName) {
    case qualityEventNames.lotResultRecorded:
      return { name: 'result', occurredAt, event: parseResult(stored) };
    case qualityEventNames.dispositionPosted:
      return {
        name: 'decision',
        occurredAt,
        event: parseStored(dispositionPostedEventSchema, stored),
      };
    default:
      throw new Error(`The supplier figures do not know the event ${eventName} (${stored.id}).`);
  }
}

/** What each event adds. A decision counts in the row of its lot's first result, so that is read too. */
async function readChanges(
  tx: AppDatabase,
  eventIds: readonly string[],
): Promise<EventToProject[]> {
  const events = (await findOutboxEventsByIds(tx, eventIds)).map(storedEventOf);
  const decidedLots = events.flatMap(({ name, event }) =>
    name === 'decision' ? [event.firstRequestId] : [],
  );
  const firstResults = new Map(
    (await findEventsOfRequests(tx, qualityEventNames.lotResultRecorded, decidedLots)).map(
      (stored) => {
        const result = parseResult(stored);
        return [result.requestId, result];
      },
    ),
  );
  return events.map((stored) => ({
    eventId: stored.event.eventId,
    branchId: stored.event.branchId,
    occurredAt: stored.occurredAt,
    change:
      stored.name === 'result'
        ? changeOfResult(stored.event)
        : changeOfDecision(stored.event, firstResults.get(stored.event.firstRequestId)),
  }));
}

/** One change for each row, whatever the order of the events. */
function changePerRow(events: readonly EventToProject[]): SupplierPeriodChange[] {
  const byRow = new Map<string, SupplierPeriodChange>();
  for (const { change } of events) {
    if (change) {
      const row = periodKeyText(change.key);
      const added = sumOfFigures(byRow.get(row)?.added ?? NO_FIGURES, change.added);
      byRow.set(row, { key: change.key, added });
    }
  }
  return [...byRow.values()];
}

/** The batch has no row of its own, so its id is the command's. It can span branches. */
function projectedAudit(commandId: string, counts: { events: number; rows: number }): AuditedRow {
  return {
    entity: 'supplier_period_stat',
    entityId: commandId,
    action: 'update',
    branchId: null,
    fields: [
      { field: 'events_projected', after: counts.events },
      { field: 'rows_changed', after: counts.rows },
    ],
  };
}

/**
 * Adds a batch of events to the figures. The rows are locked before the events are noted, so a
 * second projection of the same events waits, finds them noted, and adds nothing.
 */
const projectSupplierPeriodsCommand: CommandDefinition<
  z.infer<typeof projectSchema>,
  z.infer<typeof projectResultSchema>
> = {
  module: moduleName,
  name: 'project_supplier_periods',
  permission: { kind: 'catalogue', key: permissionKey(supplierPeriodSave) },
  schema: projectSchema,
  commandId: (input) => input.commandId,
  resultSchema: projectResultSchema,
  handle: async ({ tx, input, stamp }) => {
    const events = await readChanges(tx, input.eventIds);
    const rowIds = await lockSupplierPeriods(
      tx,
      stamp,
      changePerRow(events).map(({ key }) => key),
    );
    const newEventIds = await markEventsProjected(
      tx,
      stamp,
      events.map(({ change, ...event }) => ({
        ...event,
        supplierPeriodStatId: change && (rowIds.get(periodKeyText(change.key)) ?? null),
      })),
    );
    const changes = changePerRow(events.filter(({ eventId }) => newEventIds.has(eventId)));
    await addSupplierPeriodFigures(tx, stamp, changes);
    return {
      result: { projected: newEventIds.size },
      auditedRows: [
        projectedAudit(input.commandId, { events: newEventIds.size, rows: changes.length }),
      ],
    };
  },
};

export interface SupplierPeriodProjection {
  /** `new` reads from a little before the newest event the figures hold, `first` from the first event there is. */
  readonly from: 'new' | 'first';
  /** Ends the projection after the batch in hand. */
  readonly stop: AbortSignal;
}

/**
 * Brings the caller's supplier figures up to date with the outbox, oldest event first, one
 * transaction for each batch, and returns how many events it added. The caller is a system caller
 * that holds only `quality.supplier-period.save`.
 */
export async function projectSupplierPeriods(
  caller: WriteCaller,
  { from, stop }: SupplierPeriodProjection,
): Promise<number> {
  let projected = 0;
  let eventIds: readonly string[];
  do {
    eventIds = await withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
      const newest = from === 'new' ? await findNewestProjectedAt(tx) : null;
      const since = newest && new Date(newest.getTime() - LATE_EVENT_MS);
      return findUnprojectedEventIds(tx, { since, limit: PAGE_EVENTS });
    });
    if (eventIds.length > 0) {
      const body = { commandId: uuidv7(), eventIds };
      projected += (await executeCommand(caller, projectSupplierPeriodsCommand, body)).data
        .projected;
    }
  } while (eventIds.length === PAGE_EVENTS && !stop.aborted);
  return projected;
}
