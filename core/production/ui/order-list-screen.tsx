import { useCallback, useState } from 'react';
import { productionOrderStatuses, type ProductionOrderListQuery } from '@loomtiq/contracts';
import {
  Button,
  LookupSelect,
  PagedLoadMore,
  PlanTableCard,
  usePagedLoad,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { ListRows } from './list-rows';
import { OrderTable } from './order-table';
import type { ProductionApi } from './production-api';
import { mayDo } from './production-permission';

const PAGE_SIZE = 50;

const orderListCrumbs: Crumb[] = [
  { labelKey: 'nav.production' },
  { labelKey: 'production.orders.title' },
];

type StatusFilter = ProductionOrderListQuery['status'];

export interface OrderListScreenProps {
  api: Pick<ProductionApi, 'orders'>;
  /** Without `production.order.view` the screen shows no order. */
  grants: readonly ActionGrant[];
  onOpen: (orderId: string) => void;
  /** Absent when no order can be drafted: the person may not search the items. */
  onNew?: () => void;
}

interface OrderStatusFilterProps {
  status: StatusFilter;
  onChange: (status: StatusFilter) => void;
}

function OrderStatusFilter({ status, onChange }: OrderStatusFilterProps) {
  const t = useMessages();
  const allLabel = t('production.filter.all');
  return (
    <div className="lq-form-grid">
      <LookupSelect
        labelKey="production.orders.filter.status"
        name="status"
        filter
        placeholder={allLabel}
        value={status ?? ''}
        options={[
          { value: '', label: allLabel },
          ...productionOrderStatuses.map((known) => ({
            value: known,
            label: t(`production.order.status.${known}`),
          })),
        ]}
        onChange={(chosen) => {
          onChange(productionOrderStatuses.find((known) => known === chosen));
        }}
      />
    </div>
  );
}

function OrderList({ api, grants, onOpen, onNew }: OrderListScreenProps) {
  const t = useMessages();
  const [status, setStatus] = useState<StatusFilter>(undefined);
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.orders({ status, pageSize: PAGE_SIZE, pageToken }),
    [api, status],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const hasMore = state.kind === 'ready' && state.nextPageToken !== null;
  return (
    <PageFrame
      crumbs={orderListCrumbs}
      titleKey="production.orders.title"
      subtitle={t('production.orders.subtitle')}
      actions={
        onNew !== undefined && mayDo(grants, 'production.order.save') ? (
          <Button primary onClick={onNew}>
            {t('production.orders.new')}
          </Button>
        ) : null
      }
    >
      <PlanTableCard
        label={t('production.orders.title')}
        toolbar={<OrderStatusFilter status={status} onChange={setStatus} />}
        footer={hasMore ? <PagedLoadMore state={state} onLoadMore={loadMore} /> : null}
      >
        <ListRows
          state={state}
          words={{
            error: 'production.orders.error.load',
            empty: 'production.orders.empty',
            emptyFiltered: 'production.orders.empty.filtered',
          }}
          isFiltered={status !== undefined}
          onClearFilters={() => {
            setStatus(undefined);
          }}
          onRetry={retry}
        >
          {(rows) => <OrderTable rows={rows} onOpen={onOpen} />}
        </ListRows>
      </PlanTableCard>
    </PageFrame>
  );
}

/** The production orders of the branch, with how far each one is. */
export function OrderListScreen(props: OrderListScreenProps) {
  if (!mayDo(props.grants, 'production.order.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <OrderList {...props} />;
}
