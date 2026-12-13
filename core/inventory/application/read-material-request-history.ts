import { AuditInputError, listRecordHistory } from '@loomtiq/audit';
import {
  documentHistoryQuerySchema,
  toDocumentHistoryPage,
  type DocumentHistoryPage,
} from '@loomtiq/contracts';
import { refusePageToken } from '../domain/page-cursor';
import { moduleName } from '../domain/name';
import { findMaterialRequestBranch } from '../infra/material-request-queries';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

/**
 * Who raised, cancelled or issued a request, and when, newest first. The request is loaded in the
 * caller's scope first, so one of another branch or tenant is null, never an empty history.
 */
export async function readMaterialRequestHistory(
  reader: InventoryReader,
  materialRequestId: string,
  query: unknown,
): Promise<DocumentHistoryPage | null> {
  const { pageSize, pageToken } = parseQuery(documentHistoryQuerySchema, query);
  return readInScope(reader, async (tx) => {
    const branchId = await findMaterialRequestBranch(tx, materialRequestId);
    if (branchId === null) {
      return null;
    }
    try {
      const page = await listRecordHistory(
        tx,
        {
          module: moduleName,
          entity: 'material_request',
          entityId: materialRequestId,
          limit: pageSize,
          cursor: pageToken,
        },
        [branchId],
      );
      return toDocumentHistoryPage(page);
    } catch (error) {
      if (error instanceof AuditInputError) {
        return refusePageToken();
      }
      throw error;
    }
  });
}
