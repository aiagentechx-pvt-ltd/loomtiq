import {
  inspectionMoveErrors,
  inspectionRequestStates,
  movableRequestStates,
  qualityMessages,
  type MoveToInspectionInput,
  type QualityMeasures,
  type WorklistPage,
  type WorklistQuery,
  type WorklistRow,
} from '@loomtiq/contracts';
import { memoryPage, newCommandId } from '@loomtiq/ui/form';
import type { MoveOutcome, QualityReadApi } from './quality-read-api';
import { inspectionPlacesSample, qualitySample } from './quality-sample';

export const NOT_FOUND = { code: 'WRITE-002', message: 'The record was not found.' } as const;
export const STALE_VERSION = { code: 'WRITE-003', message: 'Your save was not applied.' } as const;

function isSearched(row: WorklistRow, search: string): boolean {
  const needle = search.trim().toLowerCase();
  return (
    needle === '' ||
    row.item.code.toLowerCase().includes(needle) ||
    row.item.name.toLowerCase().includes(needle) ||
    row.lot.code.toLowerCase().includes(needle) ||
    (row.lots ?? []).some(({ code }) => code.toLowerCase().includes(needle))
  );
}

/** Every filter except the state, because the tab counts follow them. */
function matchesFilters(row: WorklistRow, query: WorklistQuery): boolean {
  return (
    isSearched(row, query.search ?? '') &&
    (query.kind === undefined || row.kind === query.kind) &&
    (query.standardCode === undefined || row.inspectionStandard?.code === query.standardCode) &&
    (query.dueTo === undefined || (row.dueDate !== null && row.dueDate <= query.dueTo)) &&
    (query.receiptModule === undefined || row.receipt?.module === query.receiptModule) &&
    (query.receiptType === undefined || row.receipt?.type === query.receiptType) &&
    (query.receiptId === undefined || row.receipt?.id === query.receiptId)
  );
}

/** The schema's rule: the receipt's module, type and id are given together or not at all. */
function hasIncompleteReceiptFilter(query: WorklistQuery): boolean {
  const given = [query.receiptModule, query.receiptType, query.receiptId].filter(
    (part) => part !== undefined,
  );
  return given.length > 0 && given.length < 3;
}

const measuresSample: QualityMeasures = {
  firstPass: { current: { passed: 47, decided: 50 }, previous: { passed: 44, decided: 48 } },
};

/** In-memory requests for the screen tests and for building screens before the backend exists. */
export class MemoryQualityReadApi implements QualityReadApi {
  #rows: WorklistRow[];
  private readonly moves = new Map<string, MoveOutcome>();

  constructor(rows: readonly WorklistRow[] = qualitySample) {
    this.#rows = [...rows];
  }

  protected findRow(requestId: string): WorklistRow | undefined {
    return this.#rows.find((row) => row.requestId === requestId);
  }

  protected replaceRow(next: WorklistRow): void {
    this.#rows = this.#rows.map((row) => (row.requestId === next.requestId ? next : row));
  }

  protected listRows(): readonly WorklistRow[] {
    return this.#rows;
  }

  protected setRows(rows: readonly WorklistRow[]): void {
    this.#rows = [...rows];
  }

  request(requestId: string): Promise<WorklistRow | null> {
    return Promise.resolve(this.findRow(requestId) ?? null);
  }

  worklist(query: WorklistQuery): Promise<WorklistPage> {
    if (hasIncompleteReceiptFilter(query)) {
      return Promise.reject(new Error(qualityMessages.receiptFilterIncomplete));
    }
    const filtered = this.#rows.filter((row) => matchesFilters(row, query));
    const inState = filtered.filter(
      (row) => query.state === undefined || row.state === query.state,
    );
    return Promise.resolve({
      ...memoryPage(inState, query.pageToken, query.pageSize),
      countsByState: inspectionRequestStates.map((state) => ({
        state,
        count: filtered.filter((row) => row.state === state).length,
      })),
    });
  }

  measures(): Promise<QualityMeasures> {
    return Promise.resolve(measuresSample);
  }

  moveToInspection(command: MoveToInspectionInput): Promise<MoveOutcome> {
    const stored = this.moves.get(command.commandId);
    if (stored) {
      return Promise.resolve(stored);
    }
    const outcome = this.moveOnce(command);
    if (outcome.ok) {
      this.moves.set(command.commandId, outcome);
    }
    return Promise.resolve(outcome);
  }

  private moveOnce(command: MoveToInspectionInput): MoveOutcome {
    const row = this.findRow(command.requestId);
    if (!row) {
      return { ok: false, failure: NOT_FOUND };
    }
    if (row.version !== command.expectedRequestVersion) {
      return { ok: false, failure: STALE_VERSION };
    }
    if (!movableRequestStates.some((state) => state === row.state)) {
      return { ok: false, failure: inspectionMoveErrors.requestNotMovable };
    }
    const place = inspectionPlacesSample.find(
      ({ locationId }) => locationId === command.toLocationId,
    );
    if (!place) {
      return { ok: false, failure: inspectionMoveErrors.notInspectionPlace };
    }
    const version = row.version + 1;
    this.replaceRow({ ...row, place, state: 'ready', version });
    return {
      ok: true,
      result: {
        commandId: command.commandId,
        requestId: row.requestId,
        version,
        state: 'ready',
        movementId: newCommandId(),
      },
    };
  }
}
