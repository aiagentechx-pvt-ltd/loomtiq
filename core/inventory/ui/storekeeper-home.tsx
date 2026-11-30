import { useCallback } from 'react';
import {
  EmptyState,
  ErrorState,
  KpiTile,
  KpiTiles,
  LoadingState,
  useLoaded,
} from '@loomtiq/ui/form';
import { groupedQuantityText } from './format';
import type { InventoryReadApi } from './inventory-read-api';
import { stateTilesOf, type StateTile } from './state-tiles';

const OTHER_UNITS_SEPARATOR = ' · ';

export interface StorekeeperHomeProps {
  api: InventoryReadApi;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
}

async function loadStateTiles(api: InventoryReadApi): Promise<StateTile[]> {
  const [summary, labels] = await Promise.all([api.stockSummary({}), api.stockStateLabels()]);
  return stateTilesOf(summary, labels.states);
}

/** The branch's stock by state, one tile per state and one line per unit. Reads only. */
export function StorekeeperHome({ api, onOpenState }: StorekeeperHomeProps) {
  const load = useCallback(() => loadStateTiles(api), [api]);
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
          value={groupedQuantityText(first)}
          detail={
            others.length === 0
              ? undefined
              : others.map(groupedQuantityText).join(OTHER_UNITS_SEPARATOR)
          }
          tone={tone}
          onOpen={() => {
            onOpenState(stateKey);
          }}
        />
      ))}
    </KpiTiles>
  );
}
