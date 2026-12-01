import type { WorklistRow } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { findRequest } from '../infra/worklist-queries';
import { inTenantScope, worklistRows, type QualityReader } from './read-worklist';

/** One request as a worklist row. The disposition screen reads it. */
export async function readRequest(reader: QualityReader, requestId: string): Promise<WorklistRow> {
  return inTenantScope(reader, async (tx) => {
    const record = await findRequest(tx, reader.branchId, requestId);
    if (!record) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
    }
    const [row] = await worklistRows(tx, reader, [record]);
    if (!row) {
      throw new Error(`Request ${requestId} produced no worklist row.`);
    }
    return row;
  });
}
