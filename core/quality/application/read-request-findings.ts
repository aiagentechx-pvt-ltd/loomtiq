import { receivingFindingsSchema, type ReceivingFindings } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { findRequest } from '../infra/worklist-queries';
import { inTenantScope, type QualityReader } from './read-worklist';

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
    const { sourceModule, sourceType, sourceId, sourceLineId } = record;
    const { receivingFindings } = reader.ports;
    if (
      !receivingFindings ||
      sourceModule === null ||
      sourceType === null ||
      sourceId === null ||
      sourceLineId === null
    ) {
      return { rows: [] };
    }
    const rows = await receivingFindings(tx, {
      module: sourceModule,
      type: sourceType,
      id: sourceId,
      lineId: sourceLineId,
    });
    return receivingFindingsSchema.parse({ rows });
  });
}
