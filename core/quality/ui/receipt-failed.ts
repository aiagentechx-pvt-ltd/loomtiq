import { receiptFailVerdict, type WorklistRow } from '@loomtiq/contracts';

/** Whether this request's receipt has a recorded fail, so nothing of it can be released. */
export function receiptFailed(row: WorklistRow): boolean {
  return (
    row.receiptResult !== undefined &&
    row.receiptResult !== null &&
    row.receiptResult.verdict === receiptFailVerdict
  );
}
