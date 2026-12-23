import { z } from 'zod';
import { printJobPageSchema, printJobsQuerySchema, type PrintJobPage } from '@loomtiq/contracts';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { AppDatabase } from '@loomtiq/db';
import {
  findLatestOutcomes,
  pagePrintLog,
  type PrintLogCursor,
} from '../infra/print-job-repository';
import type { PersonNames, ReprintReasonLabels } from './ports';
import { reprintReasonLabel } from './read-reprint-reasons';

/** Who is reading the print log: the scope's rows, narrowed to the caller's active branch. */
export interface PrintLogReader {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly branchId: string;
  readonly personNames: PersonNames;
  readonly reprintReasonLabels?: ReprintReasonLabels;
}

const CURSOR_SEPARATOR = ':';

/** A job that was never sent has no outcome row; the contract's closest word is "not confirmed". */
const NEVER_SENT_OUTCOME = 'unknown';

const idSchema = z.uuid();

function refusePageToken(): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field: 'pageToken', message: 'This page token is not one this list gave.' }],
  });
}

function cursorOf(pageToken: string | undefined): PrintLogCursor | null {
  if (pageToken === undefined) {
    return null;
  }
  const [jobId, labelId, ...extra] = pageToken.split(CURSOR_SEPARATOR);
  const parsed = z.tuple([idSchema, idSchema]).safeParse([jobId, labelId]);
  if (!parsed.success || extra.length > 0) {
    return refusePageToken();
  }
  return { jobId: parsed.data[0], labelId: parsed.data[1] };
}

function parseQuery(query: unknown) {
  const result = printJobsQuerySchema.safeParse(query);
  if (!result.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(result.error.issues),
    });
  }
  return result.data;
}

/**
 * The branch's printed labels, newest job first: one statement for the page, one for the outcomes
 * and one port call for the printers' names, whatever the page size (R23).
 */
export function readPrintJobs(reader: PrintLogReader, query: unknown): Promise<PrintJobPage> {
  const { pageSize, pageToken } = parseQuery(query);
  const after = cursorOf(pageToken);
  return withScopedTransaction(reader.db, reader.auth, reader.resolver, async (tx) => {
    const found = await pagePrintLog(tx, {
      branchId: reader.branchId,
      after,
      limit: pageSize + 1,
    });
    const page = found.slice(0, pageSize);
    const last = page.at(-1);
    if (last === undefined) {
      return printJobPageSchema.parse({ rows: [], nextPageToken: null });
    }
    const outcomes = await findLatestOutcomes(tx, [...new Set(page.map((row) => row.jobId))]);
    const names = await reader.personNames(tx, [...new Set(page.map((row) => row.printedBy))]);
    const rows = page.map((row) => {
      // A removed or renamed user has no name from the port; the id keeps the row, so one user never breaks the log for everyone.
      const name = names.get(row.printedBy) ?? row.printedBy;
      return {
        jobId: row.jobId,
        kind: row.kind,
        printerName: row.printerName,
        subjectCode: row.subjectCode,
        printedBy: { id: row.printedBy, name },
        printedAt: row.printedAt.toISOString(),
        reprintReason: row.reasonCode,
        reprintReasonLabel:
          row.reasonCode === null
            ? null
            : reprintReasonLabel(row.reasonCode, reader.reprintReasonLabels),
        outcome: outcomes.get(row.jobId) ?? NEVER_SENT_OUTCOME,
      };
    });
    const hasMore = found.length > page.length;
    return printJobPageSchema.parse({
      rows,
      nextPageToken: hasMore ? `${last.jobId}${CURSOR_SEPARATOR}${last.labelId}` : null,
    });
  });
}
