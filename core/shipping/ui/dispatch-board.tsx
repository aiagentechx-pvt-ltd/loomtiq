import { useCallback, useState } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PlanTableCard,
  Tabs,
  usePagedLoad,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DispatchTable } from './dispatch-table';
import {
  dispatchTabOf,
  dispatchTabs,
  isDispatchTabKey,
  type DispatchTabKey,
} from './dispatch-tabs';
import type { ShippingApi } from './shipping-api';

const dispatchCrumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'shipping.title' }];

export interface DispatchBoardProps {
  api: Pick<ShippingApi, 'dispatches'>;
  onNew: () => void;
  onOpen: (dispatchId: string) => void;
}

/** The branch's dispatches by status. A number opens the dispatch; "New dispatch" starts one. */
export function DispatchBoard({ api, onNew, onOpen }: DispatchBoardProps) {
  const t = useMessages();
  const [tabKey, setTabKey] = useState<DispatchTabKey>('ready');
  const tab = dispatchTabOf(tabKey);
  // The list has no paging yet: it is the newest 100, so there is never a next page.
  const fetchPage = useCallback(
    async () => ({ rows: (await api.dispatches(tab.status)).rows, nextPageToken: null }),
    [api, tab.status],
  );
  const { state, retry } = usePagedLoad(fetchPage);

  return (
    <PageFrame
      crumbs={dispatchCrumbs}
      titleKey="shipping.title"
      subtitle={t('shipping.subtitle')}
      actions={
        <div className="lq-page-actions">
          <Button primary onClick={onNew}>
            {t('shipping.new')}
          </Button>
        </div>
      }
    >
      <PlanTableCard
        label={t('shipping.title')}
        toolbar={
          <Tabs
            aria-label={t('shipping.tab.label')}
            active={tabKey}
            onChange={(key) => {
              if (isDispatchTabKey(key)) {
                setTabKey(key);
              }
            }}
            items={dispatchTabs.map((entry) => ({ key: entry.key, label: t(entry.labelKey) }))}
          />
        }
      >
        {state.kind === 'loading' ? <LoadingState /> : null}
        {state.kind === 'failed' ? (
          <ErrorState titleKey="shipping.error.load" onRetry={retry} />
        ) : null}
        {state.kind === 'ready' && state.rows.length === 0 ? (
          <EmptyState kind="nothing-yet" titleKey={tab.emptyKey} />
        ) : null}
        {state.kind === 'ready' && state.rows.length > 0 ? (
          <DispatchTable rows={state.rows} onOpen={onOpen} />
        ) : null}
      </PlanTableCard>
    </PageFrame>
  );
}
