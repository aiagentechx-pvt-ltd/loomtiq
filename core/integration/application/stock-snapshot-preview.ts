import {
  integrationOperationErrors,
  integrationOperationLimits,
  stockSnapshotFieldsSchema,
  type StockSnapshotIssue,
  type StockSnapshotPreview,
} from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { fieldsFromIssues } from '@loomtiq/write';
import { z } from 'zod';
import { findConnection } from '../infra/connection-queries';
import { connectionNotFound } from './connections';
import type { IntegrationReadCaller } from './read-connections';
import { invalidRequest } from './refusal';
import { parseStockFile } from './stock-snapshot-parse';

const previewRequestSchema = z.object({
  connectionId: z.uuid(),
  takenAt: stockSnapshotFieldsSchema.shape.takenAt,
});

/** The contract gives every issue a row, and the time stands for the whole file, so it is shown on row 1. */
function takenAtIssues(takenAt: string, now: Date): StockSnapshotIssue[] {
  if (new Date(takenAt) <= now) return [];
  return [
    {
      rowNumber: 1,
      field: 'takenAt',
      ...integrationOperationErrors.takenAtInFuture,
      value: takenAt,
    },
  ];
}

/** Names the problems of a stock file, and stores nothing. */
export async function previewStockSnapshot(
  caller: Pick<IntegrationReadCaller, 'db' | 'auth' | 'resolver'>,
  upload: { readonly request: unknown; readonly bytes: Uint8Array; readonly now: Date },
): Promise<StockSnapshotPreview> {
  const request = previewRequestSchema.safeParse(upload.request);
  if (!request.success) throw invalidRequest(fieldsFromIssues(request.error.issues));
  const { connectionId, takenAt } = request.data;
  const connection = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    findConnection(tx, connectionId),
  );
  if (!connection) throw connectionNotFound(connectionId);

  const file = await parseStockFile(upload.bytes);
  const issues = [...takenAtIssues(takenAt, upload.now), ...file.issues];
  return {
    rowCount: file.rowCount,
    issueCount: issues.length,
    issues: issues.slice(0, integrationOperationLimits.snapshotIssuesShownMax),
  };
}
