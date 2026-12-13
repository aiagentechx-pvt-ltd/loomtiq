import type { DocumentHistoryPage } from '@loomtiq/contracts';

export interface DocumentHistoryTarget {
  kind: 'purchaseOrder' | 'expectedReceipt' | 'goodsReceipt';
  id: string;
}

/** A port of its own: screens that read the board or a document do not need it. */
export interface DocumentHistoryApi {
  history(target: DocumentHistoryTarget, pageToken?: string): Promise<DocumentHistoryPage>;
}
