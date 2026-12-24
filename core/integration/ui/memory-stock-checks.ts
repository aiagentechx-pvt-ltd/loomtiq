import {
  integrationOperationErrors,
  type StockCheck,
  type StockSnapshotPreview,
  type StockSnapshotResult,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { writeRefusal } from '@loomtiq/write/envelope';
import type {
  ImportStockSnapshot,
  IntegrationWriteResult,
  StockCheckRequest,
} from './integration-api';
import { MemoryReceipts } from './memory-receipts';
import { stockCheckSample } from './stock-check-sample';

/** The rows that a stock file has in the sample store, whatever is in it. */
const SAMPLE_ROW_COUNT = stockCheckSample.snapshot.rowCount;

/** The stock files and checks of the sample store. It does not read a file: every one is clean. */
export class MemoryStockChecks {
  private readonly latestByConnection: Map<string, StockCheck>;
  private readonly snapshotByConnection: Map<string, StockCheck['snapshot']>;
  private readonly importReceipts = new MemoryReceipts<StockSnapshotResult>();
  private readonly checkReceipts = new MemoryReceipts<StockCheck>();

  constructor(checks: readonly StockCheck[]) {
    this.latestByConnection = new Map(checks.map((check) => [check.connectionId, check]));
    this.snapshotByConnection = new Map(
      checks.map(({ connectionId, snapshot }) => [connectionId, snapshot]),
    );
  }

  latest(connectionId: string): Promise<StockCheck | null> {
    return Promise.resolve(structuredClone(this.latestByConnection.get(connectionId) ?? null));
  }

  preview(): Promise<IntegrationWriteResult<StockSnapshotPreview>> {
    return Promise.resolve({
      ok: true,
      result: { rowCount: SAMPLE_ROW_COUNT, issueCount: 0, issues: [] },
    });
  }

  importFile(command: ImportStockSnapshot): Promise<IntegrationWriteResult<StockSnapshotResult>> {
    return this.importReceipts.answer(command, () => {
      const { commandId, connectionId, takenAt } = command;
      const snapshot = { id: newCommandId(), takenAt, rowCount: SAMPLE_ROW_COUNT };
      this.snapshotByConnection.set(connectionId, snapshot);
      return {
        ok: true,
        result: { commandId, snapshotId: snapshot.id, rowCount: SAMPLE_ROW_COUNT },
      };
    });
  }

  run(command: StockCheckRequest): Promise<IntegrationWriteResult<StockCheck>> {
    return this.checkReceipts.answer(command, () => {
      const { connectionId } = command;
      const snapshot = this.snapshotByConnection.get(connectionId);
      if (snapshot === undefined) {
        return writeRefusal(integrationOperationErrors.noSnapshot, 'connectionId');
      }
      const check: StockCheck = {
        ...structuredClone(stockCheckSample),
        checkId: newCommandId(),
        connectionId,
        snapshot,
        checkedAt: new Date().toISOString(),
        trigger: 'person',
      };
      this.latestByConnection.set(connectionId, check);
      return { ok: true, result: check };
    });
  }
}
