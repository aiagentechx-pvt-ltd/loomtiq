import {
  inspectionRequestStates,
  type WorklistPage,
  type WorklistQuery,
  type WorklistRow,
} from '@loomtiq/contracts';
import { memoryPage } from '@loomtiq/ui/form';
import type { QualityReadApi } from './quality-read-api';
import { qualitySample } from './quality-sample';

function isSearched(row: WorklistRow, search: string): boolean {
  const needle = search.trim().toLowerCase();
  return (
    needle === '' ||
    row.item.code.toLowerCase().includes(needle) ||
    row.item.name.toLowerCase().includes(needle) ||
    row.lot.code.toLowerCase().includes(needle)
  );
}

/** Every filter except the state, because the tab counts follow them. */
function matchesFilters(row: WorklistRow, query: WorklistQuery): boolean {
  return (
    isSearched(row, query.search ?? '') &&
    (query.kind === undefined || row.kind === query.kind) &&
    (query.dueTo === undefined || (row.dueDate !== null && row.dueDate <= query.dueTo))
  );
}

/** In-memory requests for the screen tests and for building screens before the backend exists. */
export class MemoryQualityReadApi implements QualityReadApi {
  constructor(private readonly rows: readonly WorklistRow[] = qualitySample) {}

  worklist(query: WorklistQuery): Promise<WorklistPage> {
    const filtered = this.rows.filter((row) => matchesFilters(row, query));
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
}
