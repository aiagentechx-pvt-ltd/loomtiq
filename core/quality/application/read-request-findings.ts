import {
  receivingFindingsSchema,
  type ReceivingFinding,
  type ReceivingFindings,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { findRequest } from '../infra/worklist-queries';
import type { QualityPorts } from './ports';
import { inTenantScope, type QualityReader } from './read-worklist';

/** The source document line a request names; the parts are null for a request that names none. */
export interface SourceLine {
  readonly sourceModule: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  readonly sourceLineId: string | null;
}

/** The host's findings for a source line. None without the port or without a line. */
export async function findingsOfSourceLine(
  tx: AppDatabase,
  receivingFindings: QualityPorts['receivingFindings'],
  { sourceModule, sourceType, sourceId, sourceLineId }: SourceLine,
): Promise<readonly ReceivingFinding[]> {
  if (
    !receivingFindings ||
    sourceModule === null ||
    sourceType === null ||
    sourceId === null ||
    sourceLineId === null
  ) {
    return [];
  }
  return receivingFindings(tx, {
    module: sourceModule,
    type: sourceType,
    id: sourceId,
    lineId: sourceLineId,
  });
}

/** The receiving findings of the goods-receipt line a request was made from. Empty when it has no source line or the host answers for none. */
export async function readRequestFindings(
  reader: QualityReader,
  requestId: string,
): Promise<ReceivingFindings> {
  return inTenantScope(reader, async (tx) => {
    const record = await findRequest(tx, reader.branchId, requestId);
    if (!record) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
    }
    const rows = await findingsOfSourceLine(tx, reader.ports.receivingFindings, record);
    return receivingFindingsSchema.parse({ rows });
  });
}
