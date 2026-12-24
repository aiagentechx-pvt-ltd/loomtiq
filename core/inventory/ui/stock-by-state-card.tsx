import { useCallback, useEffect } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  quantityText,
  SectionCard,
  StackedMeter,
  StatusRows,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { stateMetersOf } from './state-meters';
import { stateTilesOf, type StateTile } from './state-tiles';

const OTHER_UNITS_SEPARATOR = ' · ';

/** How the card's read stands, with the states it shows once it is ready. */
export type StockByStateRead = ReturnType<typeof useLoaded<StateTile[]>>;

export interface StockByStateCardProps {
  api: InventoryReadApi;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
  /** Called by the Open stock explorer link; without it the link is not drawn. */
  onOpenStock?: () => void;
  /** Called by Try again after a failed read; the app then mounts the card anew. Without it there is no button. */
  onRetry?: () => void;
  /**
   * Called with the card's read while it loads and again when it changes, so that a page can save the
   * figures the card shows. Wrap it in `useCallback`: a new function is called with the same read again.
   */
  onRead?: (read: StockByStateRead) => void;
}

async function loadStateTiles(api: InventoryReadApi): Promise<StateTile[]> {
  const [summary, labels] = await Promise.all([api.stockSummary({}), api.stockStateLabels()]);
  return stateTilesOf(summary, labels.states);
}

function StateRows(props: {
  tiles: readonly StateTile[];
  onOpenState: (stateKey: string) => void;
}) {
  const t = useMessages();
  return (
    <StatusRows
      rows={props.tiles.map(({ stateKey, label, quantities }) => ({
        key: stateKey,
        label,
        detail: quantities.map(quantityText).join(OTHER_UNITS_SEPARATOR),
        chip: (
          <Button
            kind="link"
            size="small"
            aria-label={t('inventory.home.byState.openState', { state: label })}
            onClick={() => {
              props.onOpenState(stateKey);
            }}
          >
            {t('inventory.home.byState.open')}
          </Button>
        ),
      }))}
    />
  );
}

function StateBody(props: StockByStateCardProps) {
  const load = useCallback(() => loadStateTiles(props.api), [props.api]);
  const tiles = useLoaded(load);
  const { onRead } = props;
  useEffect(() => {
    onRead?.(tiles);
  }, [onRead, tiles]);

  if (tiles.kind === 'loading') {
    return <LoadingState />;
  }
  if (tiles.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" onRetry={props.onRetry} />;
  }
  if (tiles.value.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="inventory.home.empty" compact />;
  }
  return (
    <>
      {stateMetersOf(tiles.value).map(({ unit, segments }) => (
        <StackedMeter key={unit} segments={segments} legend />
      ))}
      <StateRows tiles={tiles.value} onOpenState={props.onOpenState} />
    </>
  );
}

/** The branch's stock as one meter for each unit, then a row for each state to open it. Reads only. */
export function StockByStateCard(props: StockByStateCardProps) {
  const t = useMessages();
  return (
    <SectionCard title={t('inventory.home.byState.title')}>
      <StateBody {...props} />
      {props.onOpenStock ? (
        <Button kind="link" onClick={props.onOpenStock}>
          {t('inventory.home.byState.openStock')}
        </Button>
      ) : null}
    </SectionCard>
  );
}
