import { useCallback, useState } from 'react';
import {
  purchaseOrderStatuses,
  purchasingLimits,
  type PurchaseOrderListQuery,
  type PurchaseOrderRow,
} from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  LookupSelect,
  PlanTableCard,
  TextField,
  usePagedLoad,
  type PagedState,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { OrderImportChrome } from './order-import-upload';
import { PurchaseOrderListTable } from './purchase-order-list-table';
import type { PurchaseOrderListApi, PurchasingOrderImportApi } from './purchasing-read-api';
import { useKnownSuppliers } from './use-known-suppliers';

const LIST_PAGE_SIZE = 50;

interface FilterValues {
  supplierId: string;
  status: PurchaseOrderRow['status'] | '';
  search: string;
}

const noFilters: FilterValues = { supplierId: '', status: '', search: '' };

function hasFilter(values: FilterValues): boolean {
  return Object.values(values).some((value) => value !== '');
}

function isStatus(value: string): value is PurchaseOrderRow['status'] {
  return purchaseOrderStatuses.some((status) => status === value);
}

function sameFilters(left: FilterValues, right: FilterValues): boolean {
  return (
    left.supplierId === right.supplierId &&
    left.status === right.status &&
    left.search === right.search
  );
}

/** Keeps the last valid search when the typed search is too long. */
function filtersForQuery(next: FilterValues, previous: FilterValues): FilterValues {
  if (next.search.trim().length > purchasingLimits.searchLengthMax) {
    return { ...next, search: previous.search };
  }
  return next;
}

function listQuery(filters: FilterValues, pageToken: string | undefined): PurchaseOrderListQuery {
  const search = filters.search.trim();
  return {
    pageSize: LIST_PAGE_SIZE,
    ...(filters.supplierId === '' ? {} : { supplierId: filters.supplierId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(search === '' ? {} : { search }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

function SearchFilter({
  values,
  onChange,
}: {
  values: FilterValues;
  onChange: (values: FilterValues) => void;
}) {
  const t = useMessages();
  const searchTooLong = values.search.trim().length > purchasingLimits.searchLengthMax;
  return (
    <TextField
      labelKey="purchasing.orderList.filter.search"
      name="search"
      filter
      value={values.search}
      hint={t('purchasing.orderList.filter.searchHint')}
      error={
        searchTooLong
          ? t('purchasing.orderList.filter.searchTooLong', {
              max: purchasingLimits.searchLengthMax,
            })
          : undefined
      }
      onChange={(search) => {
        onChange({ ...values, search });
      }}
    />
  );
}

function Filters({
  values,
  suppliers,
  onChange,
}: {
  values: FilterValues;
  suppliers: readonly SelectOption<string>[];
  onChange: (values: FilterValues) => void;
}) {
  const t = useMessages();
  const allLabel = t('purchasing.orderList.filter.all');
  return (
    <div className="lq-form-grid">
      <SearchFilter values={values} onChange={onChange} />
      <LookupSelect
        labelKey="purchasing.orderList.filter.supplier"
        name="supplierId"
        filter
        placeholder={allLabel}
        value={values.supplierId}
        options={[{ value: '', label: allLabel }, ...suppliers]}
        onChange={(supplierId) => {
          onChange({ ...values, supplierId });
        }}
      />
      <LookupSelect
        labelKey="purchasing.orderList.filter.status"
        name="status"
        filter
        placeholder={allLabel}
        value={values.status}
        options={[
          { value: '', label: allLabel },
          ...purchaseOrderStatuses.map((status) => ({
            value: status,
            label: t(`purchasing.orderList.status.${status}`),
          })),
        ]}
        onChange={(chosen) => {
          onChange({ ...values, status: isStatus(chosen) ? chosen : '' });
        }}
      />
    </div>
  );
}

function Results({
  state,
  isFiltered,
  onOpenOrder,
  onClearFilters,
  onRetry,
}: {
  state: PagedState<PurchaseOrderRow>;
  isFiltered: boolean;
  onOpenOrder: (row: PurchaseOrderRow) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') return <LoadingState />;
  if (state.kind === 'failed') {
    return <ErrorState titleKey="purchasing.orderList.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length === 0 && isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="purchasing.orderList.empty"
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  if (state.rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="purchasing.orderList.empty.nothingYet" />;
  }
  return <PurchaseOrderListTable rows={state.rows} onOpenOrder={onOpenOrder} />;
}

export interface PurchaseOrderListProps {
  api: PurchaseOrderListApi;
  /** When set, the list offers "Upload purchase orders". */
  orderImportApi?: PurchasingOrderImportApi;
  /** The host decides where a row goes, such as the order detail screen. */
  onOpenOrder: (row: PurchaseOrderRow) => void;
}

/** Find purchase orders by supplier, status or search, and open one. */
export function PurchaseOrderList({ api, orderImportApi, onOpenOrder }: PurchaseOrderListProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<FilterValues>(noFilters);
  const [queryFilters, setQueryFilters] = useState<FilterValues>(noFilters);

  const applyFilters = useCallback((next: FilterValues) => {
    setFilters(next);
    setQueryFilters((previous) => {
      const candidate = filtersForQuery(next, previous);
      return sameFilters(candidate, previous) ? previous : candidate;
    });
  }, []);

  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.purchaseOrders(listQuery(queryFilters, pageToken)),
    [api, queryFilters],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const suppliers = useKnownSuppliers(state);

  return (
    <>
      {orderImportApi ? <OrderImportChrome api={orderImportApi} onImported={retry} /> : null}
      <PlanTableCard
        label={t('purchasing.orderList.title')}
        toolbar={<Filters values={filters} suppliers={suppliers} onChange={applyFilters} />}
        footer={
          state.kind === 'ready' && state.nextPageToken !== null ? (
            <LoadMore
              nextPageToken={state.nextPageToken}
              isLoadingMore={state.isLoadingMore}
              hasFailed={state.hasLoadMoreFailed}
              onLoadMore={loadMore}
            />
          ) : null
        }
      >
        <Results
          state={state}
          isFiltered={hasFilter(filters)}
          onOpenOrder={onOpenOrder}
          onClearFilters={() => {
            applyFilters(noFilters);
          }}
          onRetry={retry}
        />
      </PlanTableCard>
    </>
  );
}
