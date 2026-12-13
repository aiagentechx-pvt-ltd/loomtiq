import { AuditInputError, listRecordHistory } from '@loomtiq/audit';
import {
  documentHistoryQuerySchema,
  toDocumentHistoryPage,
  type DocumentHistoryPage,
} from '@loomtiq/contracts';
import { findDocumentBranch, type DocumentHistoryTarget } from '../infra/document-branch-queries';
import { moduleName } from '../domain/name';
import { invalid, notFound } from './errors';
import { parseQuery, readInScope, type PurchasingReadCaller } from './read-support';

export type { DocumentHistoryTarget };

/**
 * Who changed which field of a document header, from what to what, newest first. The document is
 * loaded in the caller's scope first, so a document of another branch or tenant is not found.
 */
export async function readDocumentHistory(
  caller: PurchasingReadCaller,
  target: DocumentHistoryTarget,
  query: unknown,
): Promise<DocumentHistoryPage> {
  const { pageSize, pageToken } = parseQuery(documentHistoryQuerySchema, query);
  return readInScope(caller, async (tx) => {
    const branchId = await findDocumentBranch(tx, target);
    if (branchId === null) {
      throw notFound(target.entity, target.documentId);
    }
    try {
      const page = await listRecordHistory(
        tx,
        {
          module: moduleName,
          entity: target.entity,
          entityId: target.documentId,
          limit: pageSize,
          cursor: pageToken,
        },
        [branchId],
      );
      return toDocumentHistoryPage(page);
    } catch (error) {
      if (error instanceof AuditInputError) {
        throw invalid('pageToken', 'The page token is not valid.');
      }
      throw error;
    }
  });
}
