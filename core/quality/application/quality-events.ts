import {
  dispositionPostedEventSchema,
  lotResultRecordedEventSchema,
  qualityEventNames,
  type InspectionStandard,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { WriteStamp } from '@loomtiq/write';
import type { ScoreResult } from '../domain/scoring/method';
import { JUDGED_STATE, type RequestToDecide } from '../infra/disposition-repository';
import { insertOutboxEvent } from '../infra/outbox-repository';
import type { EarlierRound } from '../infra/round-queries';
import type { QualityPorts } from './ports';

const schemaByEventName = {
  [qualityEventNames.lotResultRecorded]: lotResultRecordedEventSchema,
  [qualityEventNames.dispositionPosted]: dispositionPostedEventSchema,
} as const;

/** The lookup that gives an event its item's class. A host without it has events without a class. */
export type ItemClassPorts = Partial<Pick<QualityPorts, 'lookupItems'>>;

interface WriteSession {
  readonly tx: AppDatabase;
  readonly stamp: WriteStamp;
}

/** The lot an event is about, as its command has it. */
interface LotOfEvent {
  readonly request: Pick<
    RequestToDecide,
    'id' | 'branchId' | 'kind' | 'previousRequestId' | 'supplierId' | 'itemId'
  >;
  /** The rounds before this request's own, newest first. */
  readonly earlierRounds: readonly EarlierRound[];
  readonly itemClass: string | null;
  /** The branch's business date. Left out, the event takes the date of the stamp in UTC, as the stock does. */
  readonly businessDate: string | undefined;
}

/** The class of each item now, in one lookup. An item without a class has no entry. */
export async function readItemClasses(
  tx: AppDatabase,
  { lookupItems }: ItemClassPorts,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const items = await lookupItems?.(tx, [...new Set(itemIds)]);
  return new Map(
    [...(items ?? [])].flatMap(([itemId, { itemClass }]) =>
      itemClass ? [[itemId, itemClass] as const] : [],
    ),
  );
}

/** The class of one item now; null when it has none. */
export async function readItemClass(
  tx: AppDatabase,
  ports: ItemClassPorts,
  itemId: string,
): Promise<string | null> {
  return (await readItemClasses(tx, ports, [itemId])).get(itemId) ?? null;
}

/** Stores one event in the command's own transaction, so a refused or replayed command leaves none. */
async function appendEvent(
  { tx, stamp }: WriteSession,
  {
    eventName,
    lot,
    facts,
  }: {
    readonly eventName: keyof typeof schemaByEventName;
    readonly lot: LotOfEvent;
    readonly facts: object;
  },
): Promise<void> {
  const { request, earlierRounds, itemClass, businessDate } = lot;
  // A request that follows one decided `inspect_more` is a further round; one that follows another decision inspects the lot again.
  const firstRound = earlierRounds.at(-1);
  const eventId = uuidv7();
  const occurredAt = stamp.at.toISOString();
  const parsed = schemaByEventName[eventName].safeParse({
    eventId,
    occurredAt,
    branchId: request.branchId,
    requestId: request.id,
    firstRequestId: firstRound?.requestId ?? request.id,
    isReinspection: (firstRound ?? request).previousRequestId !== null,
    requestKind: request.kind,
    supplierId: request.supplierId,
    itemId: request.itemId,
    itemClass,
    businessDate: businessDate ?? occurredAt.slice(0, 10),
    ...facts,
  });
  if (!parsed.success) {
    // The log keeps an error's message but not its cause, so the message names the fields.
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Request ${request.id} does not fit the event ${eventName} at ${fields}.`, {
      cause: parsed.error,
    });
  }
  await insertOutboxEvent(tx, stamp, {
    id: eventId,
    branchId: request.branchId,
    eventName,
    requestId: request.id,
    payload: parsed.data,
  });
}

/** The figure that suppliers are compared by; null when the standard names none, or the lot has none. */
function headlineOf({ headlineMeasureCode }: InspectionStandard, { measures }: ScoreResult) {
  const measure = measures.find(({ code }) => code === headlineMeasureCode);
  return measure === undefined ? null : { code: measure.code, value: measure.value };
}

/** Tells that a lot has its result. Call it once, after the result is stored. */
export async function appendLotResultEvent(
  session: WriteSession,
  lot: LotOfEvent,
  { standard, score }: { readonly standard: InspectionStandard; readonly score: ScoreResult },
): Promise<void> {
  await appendEvent(session, {
    eventName: qualityEventNames.lotResultRecorded,
    lot,
    facts: { verdict: score.verdict, headline: headlineOf(standard, score) },
  });
}

/** What a decision does with one stock key. */
interface DecidedPart {
  readonly action: string;
  readonly quantity: { readonly value: string; readonly unit: string };
}

/** Tells that a lot was decided. Call it once, after the decision is stored. */
export async function appendDecisionEvent(
  session: WriteSession,
  lot: Omit<LotOfEvent, 'request'> & { readonly request: RequestToDecide },
  decision: {
    readonly dispositionId: string;
    readonly action: string;
    readonly parts: readonly DecidedPart[];
  },
): Promise<void> {
  const { dispositionId, action, parts } = decision;
  const { lotValue, lotUnit } = lot.request;
  // A request that names no stock is decided as one part.
  const wholeLot = { action, quantity: { value: lotValue, unit: lotUnit } };
  await appendEvent(session, {
    eventName: qualityEventNames.dispositionPosted,
    lot,
    facts: {
      dispositionId,
      hasLotResult: lot.request.state === JUDGED_STATE || lot.earlierRounds.length > 0,
      action,
      parts: (parts.length > 0 ? parts : [wholeLot]).map((part) => ({
        action: part.action,
        // A stored quantity carries trailing zeros; an event never does.
        quantity: {
          value: plainString(parseDecimal(part.quantity.value)),
          unit: part.quantity.unit,
        },
      })),
    },
  });
}
