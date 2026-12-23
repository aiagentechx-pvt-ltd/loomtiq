import {
  qualityCommandPaths,
  receiptRejectedSchema,
  receiptResultRecordedSchema,
  type RecordReceiptResultInput,
  type RejectReceiptInput,
} from '@loomtiq/contracts';
import { readCommandRefusal } from '@loomtiq/write/envelope';
import type { ReceiptRejectOutcome, ReceiptResultOutcome } from './quality-read-api';

type QualitySend = (path: string, init?: RequestInit) => Promise<Response>;

async function readData(response: Response): Promise<unknown> {
  const envelope = (await response.json()) as { ['data']?: unknown };
  return envelope['data'];
}

/** POST helpers for the receipt result and rejection routes. */
export function httpQualityReceiptCommands(send: QualitySend) {
  return {
    async recordReceiptResult(command: RecordReceiptResultInput): Promise<ReceiptResultOutcome> {
      const response = await send(qualityCommandPaths.receiptResults, {
        method: 'POST',
        body: JSON.stringify(command),
      });
      if (!response.ok) {
        return { ok: false, failure: await readCommandRefusal(response) };
      }
      return {
        ok: true,
        result: receiptResultRecordedSchema.parse(await readData(response)),
      };
    },
    async rejectReceipt(command: RejectReceiptInput): Promise<ReceiptRejectOutcome> {
      const response = await send(qualityCommandPaths.receiptRejections, {
        method: 'POST',
        body: JSON.stringify(command),
      });
      if (!response.ok) {
        return { ok: false, failure: await readCommandRefusal(response) };
      }
      return { ok: true, result: receiptRejectedSchema.parse(await readData(response)) };
    },
  };
}
