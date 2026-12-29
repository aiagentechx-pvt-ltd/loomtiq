import type { WorklistQuery } from '@loomtiq/contracts';
import type { WorklistFilterValues } from './worklist-filters';

const COLUMN_PAGE_SIZE = 20;

/** The request states the board draws a column for, in order. */
export const boardStates = ['requested', 'ready', 'in_progress', 'awaiting_decision'] as const;

export type BoardState = (typeof boardStates)[number];

export function columnQuery(
  state: BoardState,
  filters: WorklistFilterValues & { readonly mine?: boolean },
  pageToken: string | undefined,
): WorklistQuery {
  const search = filters.search.trim();
  return {
    state,
    pageSize: COLUMN_PAGE_SIZE,
    ...(search === '' ? {} : { search }),
    ...(filters.kind === '' ? {} : { kind: filters.kind }),
    ...(filters.standardCode === '' ? {} : { standardCode: filters.standardCode }),
    ...(pageToken === undefined ? {} : { pageToken }),
    ...(filters.mine === true ? { mine: true } : {}),
  };
}

export function hasFilter(filters: WorklistFilterValues): boolean {
  return filters.search.trim() !== '' || filters.kind !== '' || filters.standardCode !== '';
}
