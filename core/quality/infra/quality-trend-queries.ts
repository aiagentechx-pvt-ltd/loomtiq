import { and, count, desc, eq, gte, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { qualityEventNames } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { outboxEvent } from './outbox-schema';
import { lotResult, resultMeasure } from './result-schema';
import { defectRecord, inspection, inspectionUnit, resultVoid } from './schema';

/** The instant of an event is at most this many days before its business date, wherever the branch is. */
const DAYS_BEFORE_BUSINESS_DATE = 2;

const payloadText = (path: SQL) => sql<string>`${outboxEvent.payload} ${path}`;
const businessDate = payloadText(sql`->> 'businessDate'`);
const headlineCode = payloadText(sql`-> 'headline' ->> 'code'`);
const headlineValue = payloadText(sql`-> 'headline' ->> 'value'`);

export interface IncomingLots {
  readonly branchId: string;
  /** Undefined for the lots of every supplier. */
  readonly supplierId: string | undefined;
  /** The first business date. */
  readonly from: string;
}

/** The lot results of incoming lots. The business date is the event's: no table derives it from an instant. */
const resultsOf = ({ branchId, supplierId, from }: IncomingLots) =>
  and(
    eq(outboxEvent.branchId, branchId),
    eq(outboxEvent.eventName, qualityEventNames.lotResultRecorded),
    // Lets the index on the instant leave out the events of earlier times.
    gte(
      outboxEvent.createdAt,
      new Date(`${addDaysToBusinessDate(from, -DAYS_BEFORE_BUSINESS_DATE)}T00:00:00.000Z`),
    ),
    gte(businessDate, from),
    eq(payloadText(sql`->> 'requestKind'`), 'incoming'),
    eq(payloadText(sql`->> 'isReinspection'`), 'false'),
    supplierId === undefined
      ? isNotNull(payloadText(sql`->> 'supplierId'`))
      : eq(payloadText(sql`->> 'supplierId'`), supplierId.toLowerCase()),
  );

/** A further round of a lot is judged with the units of the first, so only the first result is averaged. */
const firstRound = sql`${outboxEvent.requestId}::text = ${payloadText(sql`->> 'firstRequestId'`)}`;

export interface ScoredDay {
  readonly businessDate: string;
  readonly lots: number;
  /** The headline figures of the day's lots, added up. */
  readonly total: string;
}

/** The first results with this headline measure, added up for each business date that has one. */
export function findScoredDays(
  tx: AppDatabase,
  lots: IncomingLots,
  measureCode: string,
): Promise<ScoredDay[]> {
  return tx
    .select({
      businessDate,
      lots: count(),
      total: sql<string>`sum((${headlineValue})::numeric)::text`,
    })
    .from(outboxEvent)
    .where(and(resultsOf(lots), firstRound, eq(headlineCode, measureCode)))
    .groupBy(businessDate);
}

/** The limit that the newest lot with this headline measure was judged against. Null without one. */
export async function findNewestLimit(
  tx: AppDatabase,
  lots: IncomingLots,
  measureCode: string,
): Promise<string | null> {
  const [newest] = await tx
    .select({ limit: resultMeasure.limitValue })
    .from(outboxEvent)
    .innerJoin(inspection, eq(inspection.requestId, outboxEvent.requestId))
    .innerJoin(lotResult, eq(lotResult.inspectionId, inspection.id))
    .innerJoin(
      resultMeasure,
      and(eq(resultMeasure.lotResultId, lotResult.id), eq(resultMeasure.code, measureCode)),
    )
    .where(and(resultsOf(lots), eq(headlineCode, measureCode)))
    .orderBy(desc(outboxEvent.createdAt), desc(outboxEvent.id))
    .limit(1);
  return newest?.limit ?? null;
}

export interface CountedDefect {
  readonly code: string;
  readonly defects: number;
}

/** The defects of the lots with a result, in whatever round, by code. A voided one counts nowhere. */
export function countDefects(tx: AppDatabase, lots: IncomingLots): Promise<CountedDefect[]> {
  return tx
    .select({ code: defectRecord.defectCode, defects: count() })
    .from(outboxEvent)
    .innerJoin(inspectionUnit, eq(inspectionUnit.requestId, outboxEvent.requestId))
    .innerJoin(defectRecord, eq(defectRecord.unitId, inspectionUnit.id))
    .leftJoin(resultVoid, eq(resultVoid.defectRecordId, defectRecord.id))
    .where(and(resultsOf(lots), isNull(resultVoid.id)))
    .groupBy(defectRecord.defectCode);
}
