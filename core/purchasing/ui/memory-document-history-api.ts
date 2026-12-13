import { documentHistoryLimits, type DocumentHistoryRow } from '@loomtiq/contracts';
import { memoryPage } from '@loomtiq/ui/form';
import type { DocumentHistoryApi } from './document-history-api';

/** History rows by document id, newest first as the server sends them. A document not listed has none. */
export class MemoryDocumentHistoryApi implements DocumentHistoryApi {
  constructor(
    private readonly rowsByDocumentId: Readonly<Record<string, readonly DocumentHistoryRow[]>>,
  ) {}

  history: DocumentHistoryApi['history'] = (target, pageToken) =>
    Promise.resolve(
      memoryPage(
        this.rowsByDocumentId[target.id] ?? [],
        pageToken,
        documentHistoryLimits.pageSizeDefault,
      ),
    );
}
