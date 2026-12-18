import type { ColDef } from 'ag-grid-community';
import { gridPageSizes, type GridPageSize } from '../theme/grid';

/** Wait after the last keystroke before a list search is sent to the server. */
export const LIST_SEARCH_DEBOUNCE_MS = 300;

export interface ListRequest {
  status: 'active' | 'inactive';
  search: string;
  page: number;
  pageSize: GridPageSize;
  sortField: string;
  sortDirection: 'asc' | 'desc';
  columnFilters: Record<string, string>;
}

export interface ListResponse<T> {
  rows: T[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

export interface ListQueryState {
  status: 'active' | 'inactive';
  search: string;
  page: number;
  pageSize: GridPageSize;
  sortField: string;
  sortDirection: 'asc' | 'desc';
  columnFilters: Record<string, string>;
}

export type ListQueryAction =
  | { type: 'search'; search: string }
  | { type: 'status'; status: 'active' | 'inactive' }
  | { type: 'page'; page: number }
  | { type: 'pageSize'; pageSize: GridPageSize }
  | { type: 'sort'; field: string; direction: 'asc' | 'desc' }
  | { type: 'filters'; columnFilters: Record<string, string> }
  | { type: 'clear' };

export interface ListSort {
  field: string;
  direction: 'asc' | 'desc';
}

const DEFAULT_LIST_SORT: ListSort = { field: 'code', direction: 'asc' };

export function columnId<T>(column: ColDef<T>): string {
  if (column.colId) {
    return column.colId;
  }
  return typeof column.field === 'string' ? column.field : '';
}

/**
 * The sort the grid shows before anyone clicks a header: the first column whose definition sets
 * `sort`. AG Grid sends no sort-changed event for it, so the first request must start from it.
 */
export function initialSortFrom<T>(columns: readonly ColDef<T>[]): ListSort {
  for (const column of columns) {
    const field = columnId(column);
    if (field.length > 0 && (column.sort === 'asc' || column.sort === 'desc')) {
      return { field, direction: column.sort };
    }
  }
  return DEFAULT_LIST_SORT;
}

export function initialListQuery(sort: ListSort = DEFAULT_LIST_SORT): ListQueryState {
  return {
    status: 'active',
    search: '',
    page: 1,
    pageSize: 25,
    sortField: sort.field,
    sortDirection: sort.direction,
    columnFilters: {},
  };
}

export function listQueryReducer(state: ListQueryState, action: ListQueryAction): ListQueryState {
  switch (action.type) {
    case 'search':
      return state.search === action.search ? state : { ...state, search: action.search, page: 1 };
    case 'status':
      return state.status === action.status ? state : { ...state, status: action.status, page: 1 };
    case 'page':
      return { ...state, page: action.page };
    case 'pageSize':
      if (!gridPageSizes.some((size) => size === action.pageSize)) {
        return state;
      }
      return { ...state, pageSize: action.pageSize, page: 1 };
    case 'sort':
      if (state.sortField === action.field && state.sortDirection === action.direction) {
        return state;
      }
      return { ...state, sortField: action.field, sortDirection: action.direction, page: 1 };
    case 'filters':
      return { ...state, columnFilters: action.columnFilters, page: 1 };
    case 'clear':
      return { ...state, search: '', columnFilters: {}, page: 1 };
    default:
      return state;
  }
}

export function toListRequest(state: ListQueryState): ListRequest {
  return {
    status: state.status,
    search: state.search,
    page: state.page,
    pageSize: state.pageSize,
    sortField: state.sortField,
    sortDirection: state.sortDirection,
    columnFilters: state.columnFilters,
  };
}

export type ListBody =
  'loading' | 'error' | 'empty-first' | 'empty-inactive' | 'empty-filtered' | 'rows';

export function listBody(input: {
  loading: boolean;
  loaded: boolean;
  error: boolean;
  total: number;
  filtered: boolean;
  status: 'active' | 'inactive';
}): ListBody {
  if (input.error && !input.loading) {
    return 'error';
  }
  if (!input.loaded) {
    return 'loading';
  }
  if (input.loading || input.total > 0) {
    return 'rows';
  }
  if (input.filtered) {
    return 'empty-filtered';
  }
  if (input.status === 'inactive') {
    return 'empty-inactive';
  }
  return 'empty-first';
}

export function textFilters(model: Record<string, unknown> | null): Record<string, string> {
  if (!model) {
    return {};
  }
  const filters: Record<string, string> = {};
  for (const [field, raw] of Object.entries(model)) {
    if (!raw || typeof raw !== 'object' || !('filter' in raw)) {
      continue;
    }
    const value = raw.filter;
    if (typeof value !== 'string') {
      continue;
    }
    const text = value.trim();
    if (text.length > 0) {
      filters[field] = text;
    }
  }
  return filters;
}

export function sameFilters(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every((key) => left[key] === right[key]);
}

export function sortFromModel(
  model: readonly { colId?: string; sort?: 'asc' | 'desc' | null }[],
  fallback: { field: string; direction: 'asc' | 'desc' },
): { field: string; direction: 'asc' | 'desc' } {
  const first = model.find((item) => item.colId && (item.sort === 'asc' || item.sort === 'desc'));
  if (!first?.colId || (first.sort !== 'asc' && first.sort !== 'desc')) {
    return fallback;
  }
  return { field: first.colId, direction: first.sort };
}

/**
 * A saved row can replace the one on the page without a refetch when the page cannot change:
 * the row is on it, nothing filters the list, and the sorted column's value is unchanged.
 * `sortField` is the row property behind the sorted column; without one, or with a dotted path
 * that a plain property read cannot follow, the order is unknown.
 */
export function canReplaceInPlace<T extends { id: string }>(input: {
  rows: readonly T[];
  replacement: T;
  filtered: boolean;
  sortField: string | undefined;
}): boolean {
  const { rows, replacement, filtered, sortField } = input;
  const current = rows.find((row) => row.id === replacement.id);
  if (!current || filtered || sortField === undefined || sortField.includes('.')) {
    return false;
  }
  const before: unknown = Reflect.get(current, sortField);
  const after: unknown = Reflect.get(replacement, sortField);
  return Object.is(before, after);
}
