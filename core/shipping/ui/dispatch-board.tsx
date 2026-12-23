import { useState } from 'react';
import { Button, MainAside } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { matchesSearch, type DispatchRow } from './dispatch-filter';
import { DispatchRegister } from './dispatch-register';
import { DispatchSummaryTiles } from './dispatch-summary-tiles';
import { dispatchTabOf, type DispatchTabKey } from './dispatch-tabs';
import { RefusedCancelAlert, type RefusedCancel } from './refused-cancel-alert';
import { SelectedDispatch } from './selected-dispatch';
import type { ShippingApi } from './shipping-api';
import type { CancelDispatchApi } from './use-cancel-dispatch';
import { useDispatchReads } from './use-dispatch-reads';

const dispatchCrumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'shipping.title' }];

export interface DispatchBoardProps {
  api: Pick<ShippingApi, 'dispatches' | 'dispatch'>;
  /** Given only for a user who may cancel a ready dispatch. */
  cancelApi?: CancelDispatchApi;
  /** Given only for a user who may create a dispatch. */
  onNew?: () => void;
  onOpen: (dispatchId: string) => void;
}

/** The selected row if it is still on show, else the first one; none when nothing shows. */
function shownRow(rows: readonly DispatchRow[], selectedId: string | null): DispatchRow | null {
  return rows.find((row) => row.dispatchId === selectedId) ?? rows[0] ?? null;
}

function NewDispatchAction({ onNew }: { onNew: () => void }) {
  const t = useMessages();
  return (
    <div className="lq-page-actions">
      <Button primary onClick={onNew}>
        {t('shipping.new')}
      </Button>
    </div>
  );
}

/**
 * The branch's dispatches by status, with counts on top and the selected one beside the register.
 * A number opens the dispatch; "New dispatch" starts one; Cancel asks for a reason first.
 */
export function DispatchBoard({ api, cancelApi, onNew, onOpen }: DispatchBoardProps) {
  const t = useMessages();
  const [tabKey, setTabKey] = useState<DispatchTabKey>('ready');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refusedCancel, setRefusedCancel] = useState<RefusedCancel | null>(null);
  const { status } = dispatchTabOf(tabKey);
  const { state, retry, tilesState, reload } = useDispatchReads(api, status);
  const loaded = state.kind === 'ready' ? state.rows : [];
  const shown = loaded.filter((row) => matchesSearch(row, search));
  const selected = shownRow(shown, selectedId);

  const reloadAfterCancel = (refused: RefusedCancel | null) => {
    setRefusedCancel(refused);
    reload();
  };

  return (
    <PageFrame
      crumbs={dispatchCrumbs}
      titleKey="shipping.title"
      subtitle={t('shipping.subtitle')}
      actions={onNew === undefined ? undefined : <NewDispatchAction onNew={onNew} />}
    >
      <RefusedCancelAlert refused={refusedCancel} onDismiss={() => setRefusedCancel(null)} />
      {tilesState.kind === 'ready' ? <DispatchSummaryTiles rows={tilesState.rows} /> : null}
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
        aside={
          selected === null ? null : (
            <SelectedDispatch
              api={api}
              row={selected}
              onOpen={onOpen}
              cancelApi={cancelApi}
              onCancelled={() => reloadAfterCancel(null)}
              onCancelRefused={reloadAfterCancel}
            />
          )
        }
      />
    </PageFrame>
  );
}
