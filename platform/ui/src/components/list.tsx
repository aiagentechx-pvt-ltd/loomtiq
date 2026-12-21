import type { ColDef } from 'ag-grid-community';
import type { MessageKey } from '../i18n/en';
import { DataGrid } from '../grid/data-grid';
import type { ServerRowAdapter } from '../grid/server-row-adapter';
import { useMessages } from '../provider/use-ui';
import { PageHeader } from '../shell/page';
import { EmptyState, ErrorState, LoadingState } from './states';

export { Breadcrumbs, PageHeader, type Crumb, type PageHeaderProps } from '../shell/page';
export {
  BulkActionBar,
  ColumnChooser,
  FilterBar,
  ReportFilterField,
  ReportFilters,
  StatusTabs,
  CountTabs,
  RowMenu,
  type BulkBarAction,
  type CountTabItem,
  type ReportFilterAction,
  type RowMenuItem,
  type ColumnToggle,
  type ColumnVisibilityApi,
} from './list-chrome';

export interface MasterListProps<T extends Record<string, unknown> = Record<string, unknown>> {
  entityKey: MessageKey;
  entityTitleKey: MessageKey;
  columns: ColDef<T>[];
  rows?: T[];
  server?: ServerRowAdapter<T>;
  status?: 'ready' | 'loading' | 'error';
  empty?: 'none' | 'first' | 'filtered';
  onRetry?: () => void;
  onClear?: () => void;
  onCreate?: () => void;
}

export function MasterList<T extends Record<string, unknown> = Record<string, unknown>>({
  entityKey,
  entityTitleKey,
  columns,
  rows,
  server,
  status = 'ready',
  empty = 'none',
  onRetry,
  onClear,
  onCreate,
}: MasterListProps<T>) {
  const t = useMessages();
  return (
    <section aria-busy={status === 'loading'}>
      <PageHeader
        titleKey={entityTitleKey}
        primaryKey="page.primary"
        primaryVars={{ entity: t(entityKey) }}
        onPrimary={onCreate}
      />
      {status === 'loading' ? <LoadingState variant="table" /> : null}
      {status === 'error' ? (
        <ErrorState titleVars={{ Entity: t(entityTitleKey) }} onRetry={onRetry} />
      ) : null}
      {status === 'ready' && empty === 'first' ? (
        <EmptyState
          kind="nothing-yet"
          titleKey="list.empty.title"
          titleVars={{ entity: t(entityKey) }}
        />
      ) : null}
      {status === 'ready' && empty === 'filtered' ? (
        <EmptyState
          kind="no-match"
          titleKey="list.empty.filtered"
          titleVars={{ entity: t(entityKey) }}
          actionKey="list.clearFilters"
          onAction={onClear}
        />
      ) : null}
      {status === 'ready' && empty === 'none' ? (
        <DataGrid<T> columnDefs={columns} rows={rows} server={server} />
      ) : null}
    </section>
  );
}
