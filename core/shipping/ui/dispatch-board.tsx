import { useCallback, useState } from 'react';
import { Button, MainAside, useLoaded, usePagedLoad } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DispatchDetailCard } from './dispatch-detail-card';
import { matchesSearch, type DispatchRow } from './dispatch-filter';
import { DispatchRegister } from './dispatch-register';
import { DispatchSummaryTiles } from './dispatch-summary-tiles';
import { dispatchTabOf, type DispatchTabKey } from './dispatch-tabs';
import type { ShippingApi } from './shipping-api';

const dispatchCrumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'shipping.title' }];

export interface DispatchBoardProps {
  api: Pick<ShippingApi, 'dispatches'>;
  onNew: () => void;
  onOpen: (dispatchId: string) => void;
}

/** The selected row if it is still on show, else the first one; none when nothing shows. */
function shownRow(rows: readonly DispatchRow[], selectedId: string | null): DispatchRow | null {
  return rows.find((row) => row.dispatchId === selectedId) ?? rows[0] ?? null;
}

/**
 * The branch's dispatches by status, with counts on top and the selected one beside the register.
 * A number opens the dispatch; "New dispatch" starts one.
 */
export function DispatchBoard({ api, onNew, onOpen }: DispatchBoardProps) {
  const t = useMessages();
  const [tabKey, setTabKey] = useState<DispatchTabKey>('ready');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { status } = dispatchTabOf(tabKey);
  // The list has no paging yet: it is the newest 100 of the tab's status, so there is never a next
  // page. Each tab asks for its own status, so an old ready dispatch is never crowded out.
  const fetchPage = useCallback(
    async () => ({ rows: (await api.dispatches(status)).rows, nextPageToken: null }),
    [api, status],
  );
  const { state, retry } = usePagedLoad(fetchPage);
  // After the tab's own read, so that read goes first. The tiles count the newest page of every status.
  const readAll = useCallback(() => api.dispatches(), [api]);
  const everyStatus = useLoaded(readAll);
  const loaded = state.kind === 'ready' ? state.rows : [];
  const shown = loaded.filter((row) => matchesSearch(row, search));
  const selected = shownRow(shown, selectedId);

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
      {everyStatus.kind === 'ready' ? <DispatchSummaryTiles rows={everyStatus.value.rows} /> : null}
      <MainAside
        main={
          <DispatchRegister
            state={state}
            shown={shown}
            tabKey={tabKey}
            onTabChange={setTabKey}
            search={search}
            onSearch={setSearch}
            onRetry={retry}
            selectedId={selected?.dispatchId ?? null}
            onSelect={setSelectedId}
            onOpen={onOpen}
          />
        }
        aside={selected === null ? null : <DispatchDetailCard row={selected} onOpen={onOpen} />}
      />
    </PageFrame>
  );
}
