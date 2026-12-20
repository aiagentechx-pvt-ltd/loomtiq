import { useCallback } from 'react';
import {
  EmptyState,
  ErrorState,
  KpiTile,
  KpiTiles,
  LoadingState,
  MainAside,
  quantityText,
  ScanField,
  useLoaded,
} from '@loomtiq/ui/form';
import { greetingKey, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { NextUpCard, WatchOutCard } from './home-slot-cards';
import type { InventoryReadApi } from './inventory-read-api';
import { stateTilesOf, type StateTile } from './state-tiles';

const OTHER_UNITS_SEPARATOR = ' · ';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.home' }];

export interface StorekeeperHomeProps {
  api: InventoryReadApi;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
  /** Who is greeted. Without it the title is the screen's name. */
  personName?: string;
}

async function loadStateTiles(api: InventoryReadApi): Promise<StateTile[]> {
  const [summary, labels] = await Promise.all([api.stockSummary({}), api.stockStateLabels()]);
  return stateTilesOf(summary, labels.states);
}

/** The scan box of the mockup, turned off: looking up by scan is not built. */
function ScanSlot() {
  return (
    <div className="lq-page-actions">
      <ScanField
        labelKey="inventory.home.scan.label"
        hintKey="inventory.home.scan.reason"
        disabled
        autoFocus={false}
        onScan={() => {}}
      />
    </div>
  );
}

function StateTiles(props: Pick<StorekeeperHomeProps, 'api' | 'onOpenState'>) {
  const load = useCallback(() => loadStateTiles(props.api), [props.api]);
  const tiles = useLoaded(load);

  if (tiles.kind === 'loading') {
    return <LoadingState />;
  }
  if (tiles.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  if (tiles.value.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.home.empty" />;
  }
  return (
    <KpiTiles>
      {tiles.value.map(({ stateKey, label, tone, quantities: [first, ...others] }) => (
        <KpiTile
          key={stateKey}
          label={label}
          value={quantityText(first)}
          detail={
            others.length === 0 ? undefined : others.map(quantityText).join(OTHER_UNITS_SEPARATOR)
          }
          tone={tone}
          onOpen={() => {
            props.onOpenState(stateKey);
          }}
        />
      ))}
    </KpiTiles>
  );
}

/** The branch's stock by state, one tile per state, beside the task and alert slots. Reads only. */
export function StorekeeperHome({ api, onOpenState, personName }: StorekeeperHomeProps) {
  const t = useMessages();
  return (
    <PageFrame
      crumbs={crumbs}
      // The hour is read on each render, as My Home does: an open page keeps its greeting until it renders again.
      titleKey={personName === undefined ? 'nav.inventory.home' : greetingKey(new Date())}
      titleVars={personName === undefined ? undefined : { name: personName }}
      subtitle={t('inventory.home.subtitle')}
      actions={<ScanSlot />}
    >
      <StateTiles api={api} onOpenState={onOpenState} />
      <MainAside main={<NextUpCard />} aside={<WatchOutCard />} />
    </PageFrame>
  );
}
