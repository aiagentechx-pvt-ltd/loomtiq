import type { IDatasource, IGetRowsParams, SortModelItem } from 'ag-grid-community';
import { gridPageSizes, type GridPageSize } from '../theme/grid';

/**
 * Community stand-in for server-loaded rows.
 * AG Grid's Server-Side Row Model is Enterprise. technical plan D21 keeps Community,
 * so this adapter feeds the client-side page model or the Infinite Row Model.
 */
export interface ServerRowRequest {
  startRow: number;
  endRow: number;
  page: number;
  pageSize: GridPageSize;
  sortModel: SortModelItem[];
  filterModel: Record<string, unknown> | null;
}

export interface ServerRowResponse<T> {
  rows: T[];
  total: number;
}

export type ServerRowLoader<T> = (request: ServerRowRequest) => Promise<ServerRowResponse<T>>;

export interface ServerRowAdapter<T> {
  mode: 'page' | 'infinite';
  pageSize: GridPageSize;
  load: ServerRowLoader<T>;
}

export function createServerRowAdapter<T>(options: {
  mode?: 'page' | 'infinite';
  pageSize?: GridPageSize;
  load: ServerRowLoader<T>;
}): ServerRowAdapter<T> {
  const pageSize = options.pageSize ?? 25;
  if (!gridPageSizes.includes(pageSize)) {
    throw new Error('Page size must be 25, 50 or 100');
  }
  return {
    mode: options.mode ?? 'page',
    pageSize,
    load: options.load,
  };
}

export function pageRequest(
  page: number,
  pageSize: GridPageSize,
  sortModel: SortModelItem[] = [],
  filterModel: Record<string, unknown> | null = null,
): ServerRowRequest {
  const safePage = Math.max(1, page);
  const startRow = (safePage - 1) * pageSize;
  return {
    startRow,
    endRow: startRow + pageSize,
    page: safePage,
    pageSize,
    sortModel,
    filterModel,
  };
}

/** Infinite Row Model datasource. One server block per getRows call. */
export function createInfiniteDatasource<T>(load: ServerRowLoader<T>): IDatasource {
  return {
    getRows(params: IGetRowsParams) {
      const pageSize = Math.max(1, params.endRow - params.startRow) as GridPageSize;
      const page = Math.floor(params.startRow / pageSize) + 1;
      load({
        startRow: params.startRow,
        endRow: params.endRow,
        page,
        pageSize: gridPageSizes.includes(pageSize) ? pageSize : 25,
        sortModel: params.sortModel,
        filterModel: (params.filterModel as Record<string, unknown> | null) ?? null,
      })
        .then((result) => {
          params.successCallback(result.rows, result.total);
        })
        .catch(() => {
          params.failCallback();
        });
    },
  };
}
