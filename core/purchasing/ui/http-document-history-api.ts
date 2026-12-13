import {
  documentHistoryLimits,
  documentHistoryPageSchema,
  documentHistoryPaths,
} from '@loomtiq/contracts';
import { readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { DocumentHistoryApi } from './document-history-api';

/** Browser client for the three purchasing history routes. The shell proxies `/v1` to the api. */
export function httpDocumentHistoryApi(fetchImpl: typeof fetch = fetch): DocumentHistoryApi {
  return {
    async history(target, pageToken) {
      const query = new URLSearchParams({
        pageSize: String(documentHistoryLimits.pageSizeDefault),
      });
      if (pageToken !== undefined) {
        query.set('pageToken', pageToken);
      }
      const path = withPathId(documentHistoryPaths[target.kind], '{documentId}', target.id);
      const response = await fetchImpl(`${path}?${query.toString()}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`The history of ${target.kind} ${target.id} could not be loaded.`);
      }
      return documentHistoryPageSchema.parse(await readWriteSuccessData(response));
    },
  };
}
