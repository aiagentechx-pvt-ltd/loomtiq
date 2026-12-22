import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { printer, printJob, printJobLabel, printJobOutcome } from './schema';

/** ADR-0033 D4: `failed` wrote nothing, so it is the one outcome that leaves a label unprinted. */
const FAILED_OUTCOME = 'failed';

/** ADR-0033 D7: a code stays issued whatever the send did, so it can always be reprinted. */
const ISSUED_CODE_KIND = 'issued_code';

export interface NewPrintJob {
  readonly id: string;
  readonly branchId: string;
  readonly commandId: string;
  readonly kind: string;
  readonly printerId: string;
  readonly copies: number;
  /** Set together on a reprint: the first print it repeats and the reason from the pack's list. */
  readonly reprintOfJobId?: string;
  readonly reasonCode?: string;
}

export interface PrintedLabel {
  readonly subjectKind: string;
  readonly subjectId: string;
  readonly subjectCode: string;
}

export interface StoredPrintJob {
  readonly printerId: string;
  readonly kind: string;
  readonly copies: number;
  /** In the order they were printed. */
  readonly labels: readonly PrintedLabel[];
}

/** Labels this module prints always name their subject; a row with no subject id is left out. */
function withSubjectId(
  rows: readonly { subjectKind: string; subjectId: string | null; subjectCode: string }[],
): PrintedLabel[] {
  return rows.flatMap(({ subjectId, ...label }) =>
    subjectId === null ? [] : [{ ...label, subjectId }],
  );
}

function newRow(stamp: WriteStamp, branchId: string) {
  return { ...stampInsert({ ...stamp, version: 1 }), branchId };
}

/** Stores a first print and its labels: two statements, however many labels. */
export async function insertPrintJob(
  tx: AppDatabase,
  input: { job: NewPrintJob; labels: readonly PrintedLabel[]; stamp: WriteStamp },
): Promise<void> {
  const { job, labels, stamp } = input;
  await tx.insert(printJob).values({ ...newRow(stamp, job.branchId), ...job });
  await tx
    .insert(printJobLabel)
    .values(labels.map((label) => ({ ...newRow(stamp, job.branchId), jobId: job.id, ...label })));
}

export async function insertPrintOutcome(
  tx: AppDatabase,
  input: {
    outcome: { id: string; branchId: string; jobId: string; outcome: string; attemptedAt: Date };
    stamp: WriteStamp;
  },
): Promise<void> {
  const { outcome, stamp } = input;
  await tx.insert(printJobOutcome).values({ ...newRow(stamp, outcome.branchId), ...outcome });
}

/** A label of this kind already printed at the branch for any of these subjects: not a `failed` one. */
function printedCondition(query: {
  branchId: string;
  kind: string;
  subjectIds: readonly string[];
}) {
  return and(
    eq(printJob.branchId, query.branchId),
    eq(printJob.kind, query.kind),
    inArray(printJobLabel.subjectId, [...query.subjectIds]),
    or(
      isNull(printJobOutcome.id),
      ne(printJobOutcome.outcome, FAILED_OUTCOME),
      eq(printJobLabel.subjectKind, ISSUED_CODE_KIND),
    ),
  );
}

/**
 * The labels of this kind already printed for any of these subjects, in one statement (R23). A
 * label counts unless its job's outcome is `failed`: a job with no outcome yet is being sent, or its
 * send stopped part way, so a label may have come out.
 */
export function findPrintedLabels(
  tx: AppDatabase,
  query: { branchId: string; kind: string; subjectIds: readonly string[] },
): Promise<PrintedLabel[]> {
  return tx
    .selectDistinct({
      subjectKind: printJobLabel.subjectKind,
      subjectId: printJobLabel.subjectId,
      subjectCode: printJobLabel.subjectCode,
    })
    .from(printJobLabel)
    .innerJoin(printJob, eq(printJob.id, printJobLabel.jobId))
    .leftJoin(printJobOutcome, eq(printJobOutcome.jobId, printJob.id))
    .where(printedCondition(query))
    .then(withSubjectId);
}

/**
 * The jobs that printed any of these subjects (same rule as `findPrintedLabels`), oldest first, in
 * one statement (R23). Job ids are UUIDv7, so id order is print order.
 */
export function findPrintedJobIds(
  tx: AppDatabase,
  query: { branchId: string; kind: string; subjectIds: readonly string[] },
): Promise<{ jobId: string; subjectKind: string; subjectId: string }[]> {
  return tx
    .selectDistinct({
      jobId: printJob.id,
      subjectKind: printJobLabel.subjectKind,
      subjectId: printJobLabel.subjectId,
    })
    .from(printJobLabel)
    .innerJoin(printJob, eq(printJob.id, printJobLabel.jobId))
    .leftJoin(printJobOutcome, eq(printJobOutcome.jobId, printJob.id))
    .where(printedCondition(query))
    .orderBy(asc(printJob.id))
    .then((rows) =>
      rows.flatMap(({ subjectId, ...row }) => (subjectId === null ? [] : [{ ...row, subjectId }])),
    );
}

/** The codes issued at this branch under these ids, in one statement (R23). */
export function findIssuedCodes(
  tx: AppDatabase,
  query: { branchId: string; subjectIds: readonly string[] },
): Promise<{ id: string; code: string }[]> {
  return tx
    .selectDistinct({ subjectId: printJobLabel.subjectId, code: printJobLabel.subjectCode })
    .from(printJobLabel)
    .where(
      and(
        eq(printJobLabel.branchId, query.branchId),
        eq(printJobLabel.subjectKind, ISSUED_CODE_KIND),
        inArray(printJobLabel.subjectId, [...query.subjectIds]),
      ),
    )
    .then((rows) =>
      rows.flatMap(({ subjectId, code }) => (subjectId === null ? [] : [{ id: subjectId, code }])),
    );
}

/** The newest outcome of the job, or null when it was never sent. */
export async function findLatestOutcome(tx: AppDatabase, jobId: string): Promise<string | null> {
  const rows = await tx
    .select({ outcome: printJobOutcome.outcome })
    .from(printJobOutcome)
    .where(eq(printJobOutcome.jobId, jobId))
    .orderBy(desc(printJobOutcome.attemptedAt), desc(printJobOutcome.id))
    .limit(1);
  return rows[0]?.outcome ?? null;
}

/** The job of this branch with its labels, or null when it is unknown or of another branch. */
export async function findPrintJob(
  tx: AppDatabase,
  target: { branchId: string; jobId: string },
): Promise<StoredPrintJob | null> {
  const [job] = await tx
    .select({ printerId: printJob.printerId, kind: printJob.kind, copies: printJob.copies })
    .from(printJob)
    .where(and(eq(printJob.branchId, target.branchId), eq(printJob.id, target.jobId)))
    .limit(1);
  if (!job) {
    return null;
  }
  const rows = await tx
    .select({
      subjectKind: printJobLabel.subjectKind,
      subjectId: printJobLabel.subjectId,
      subjectCode: printJobLabel.subjectCode,
    })
    .from(printJobLabel)
    .where(eq(printJobLabel.jobId, target.jobId))
    .orderBy(asc(printJobLabel.id));
  return { ...job, labels: withSubjectId(rows) };
}

/** Where the previous page ended: the last label row it showed. */
export interface PrintLogCursor {
  readonly jobId: string;
  readonly labelId: string;
}

export interface PrintLogRow {
  readonly jobId: string;
  readonly labelId: string;
  readonly kind: string;
  readonly printerName: string;
  readonly subjectCode: string;
  readonly printedBy: string;
  readonly printedAt: Date;
  readonly reasonCode: string | null;
}

/**
 * One page of label rows of the branch in one statement (R23): newest job first, a job's labels in
 * the order they were printed. Ids are UUIDv7, so id order is print order.
 */
export function pagePrintLog(
  tx: AppDatabase,
  query: { branchId: string; after: PrintLogCursor | null; limit: number },
): Promise<PrintLogRow[]> {
  const { branchId, after, limit } = query;
  return tx
    .select({
      jobId: printJob.id,
      labelId: printJobLabel.id,
      kind: printJob.kind,
      printerName: printer.name,
      subjectCode: printJobLabel.subjectCode,
      printedBy: printJob.createdBy,
      printedAt: printJob.createdAt,
      reasonCode: printJob.reasonCode,
    })
    .from(printJobLabel)
    .innerJoin(printJob, eq(printJob.id, printJobLabel.jobId))
    .innerJoin(printer, eq(printer.id, printJob.printerId))
    .where(
      and(
        eq(printJob.branchId, branchId),
        after === null
          ? undefined
          : or(
              lt(printJob.id, after.jobId),
              and(eq(printJob.id, after.jobId), gt(printJobLabel.id, after.labelId)),
            ),
      ),
    )
    .orderBy(desc(printJob.id), asc(printJobLabel.id))
    .limit(limit);
}

/** The newest outcome of each of these jobs in one statement (R23). A job never sent is absent. */
export async function findLatestOutcomes(
  tx: AppDatabase,
  jobIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx
    .select({ jobId: printJobOutcome.jobId, outcome: printJobOutcome.outcome })
    .from(printJobOutcome)
    .where(inArray(printJobOutcome.jobId, [...jobIds]))
    .orderBy(desc(printJobOutcome.attemptedAt), desc(printJobOutcome.id));
  const newest = new Map<string, string>();
  for (const { jobId, outcome } of rows) {
    if (!newest.has(jobId)) {
      newest.set(jobId, outcome);
    }
  }
  return newest;
}
