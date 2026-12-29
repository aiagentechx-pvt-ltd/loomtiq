import {
  inspectionAssignmentErrors,
  inspectionMoveErrors,
  inspectionRequestStates,
  movableRequestStates,
  qualityMessages,
  type AssignInspectionRequestInput,
  type InspectionAssignees,
  type MoveToInspectionInput,
  type QualityMeasures,
  type WorklistPage,
  type WorklistQuery,
  type WorklistRow,
  type WorklistSummary,
} from '@loomtiq/contracts';
import { memoryPage, newCommandId } from '@loomtiq/ui/form';
import type { AssignOutcome, MoveOutcome, QualityReadApi } from './quality-read-api';
import { inspectionPlacesSample, qualitySample } from './quality-sample';

export const NOT_FOUND = { code: 'WRITE-002', message: 'The record was not found.' } as const;
export const STALE_VERSION = { code: 'WRITE-003', message: 'Your save was not applied.' } as const;

const CLOSED_STATES: ReadonlySet<WorklistRow['state']> = new Set(['decided', 'cancelled']);

/** The signed-in person of the sample store: inspections they started are theirs. */
export const memoryViewer = {
  id: '0199b2a0-7c31-7abc-8def-050000000001',
  name: 'Sample Inspector',
} as const;

/** A second person who can take a request in the sample store. */
export const memoryLead = {
  id: '0199b2a0-7c31-7abc-8def-050000000002',
  name: 'Sample Lead',
} as const;

const sampleAssignees: InspectionAssignees = { people: [memoryViewer, memoryLead] };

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

function isMine(row: WorklistRow, viewerId: string): boolean {
  return row.assignee?.id === viewerId || row.inspector?.id === viewerId;
}

/** Every filter except the state, because the tab counts follow them. */
function matchesFilters(row: WorklistRow, query: WorklistQuery, viewerId: string): boolean {
  return (
    isSearched(row, query.search ?? '') &&
    (query.kind === undefined || row.kind === query.kind) &&
    (query.standardCode === undefined || row.inspectionStandard?.code === query.standardCode) &&
    (query.dueTo === undefined || (row.dueDate !== null && row.dueDate <= query.dueTo)) &&
    (query.receiptModule === undefined || row.receipt?.module === query.receiptModule) &&
    (query.receiptType === undefined || row.receipt?.type === query.receiptType) &&
    (query.receiptId === undefined || row.receipt?.id === query.receiptId) &&
    (query.mine !== true || isMine(row, viewerId))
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

const SAMPLE_TURNAROUND_MINUTES = 1260;
const SAMPLE_WINDOW_DAYS = 30;

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function isOpen(row: WorklistRow): boolean {
  return !CLOSED_STATES.has(row.state);
}

/** The figures the sample rows give on today's UTC date, with a sample turnaround. */
function summaryOfRows(rows: readonly WorklistRow[], today = utcToday()): WorklistSummary {
  const open = rows.filter(isOpen);
  const overdue = open.filter((row) => row.dueDate !== null && row.dueDate < today);
  const oldest = [...overdue].sort((left, right) => {
    const leftDue = left.dueDate ?? '';
    const rightDue = right.dueDate ?? '';
    return leftDue === rightDue
      ? left.number.localeCompare(right.number)
      : leftDue.localeCompare(rightDue);
  })[0];
  return {
    dueToday: open.filter((row) => row.dueDate === today).length,
    overdue: overdue.length,
    oldestOverdue:
      oldest === undefined || oldest.dueDate === null
        ? null
        : { requestId: oldest.requestId, number: oldest.number, dueDate: oldest.dueDate },
    awaitingDecision: open.filter((row) => row.state === 'awaiting_decision').length,
    turnaround: { medianMinutes: SAMPLE_TURNAROUND_MINUTES, windowDays: SAMPLE_WINDOW_DAYS },
  };
}

/** In-memory requests for the screen tests and for building screens before the backend exists. */
export class MemoryQualityReadApi implements QualityReadApi {
  #rows: WorklistRow[];
  private readonly moves = new Map<string, MoveOutcome>();
  private readonly assignments = new Map<string, AssignOutcome>();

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

  worklistSummary(): Promise<WorklistSummary> {
    return Promise.resolve(summaryOfRows(this.#rows));
  }

  worklist(query: WorklistQuery): Promise<WorklistPage> {
    if (hasIncompleteReceiptFilter(query)) {
      return Promise.reject(new Error(qualityMessages.receiptFilterIncomplete));
    }
    const filtered = this.#rows.filter((row) => matchesFilters(row, query, memoryViewer.id));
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

  assignees(): Promise<InspectionAssignees> {
    return Promise.resolve(sampleAssignees);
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

  assign(command: AssignInspectionRequestInput): Promise<AssignOutcome> {
    const stored = this.assignments.get(command.commandId);
    if (stored) {
      return Promise.resolve(stored);
    }
    const outcome = this.assignOnce(command);
    if (outcome.ok) {
      this.assignments.set(command.commandId, outcome);
    }
    return Promise.resolve(outcome);
  }

  private assignOnce(command: AssignInspectionRequestInput): AssignOutcome {
    const row = this.findRow(command.requestId);
    if (!row) {
      return { ok: false, failure: NOT_FOUND };
    }
    if (row.version !== command.expectedVersion) {
      return { ok: false, failure: STALE_VERSION };
    }
    if (!isOpen(row)) {
      return { ok: false, failure: inspectionAssignmentErrors.requestClosed };
    }
    const person =
      command.assigneeId === null
        ? null
        : sampleAssignees.people.find((candidate) => candidate.id === command.assigneeId);
    if (person === undefined) {
      return { ok: false, failure: inspectionAssignmentErrors.notAssignable };
    }
    const version = row.version + 1;
    this.replaceRow({ ...row, assignee: person, version });
    return {
      ok: true,
      result: { commandId: command.commandId, requestId: row.requestId, version, state: row.state },
    };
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
