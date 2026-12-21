import type { PlaceRack } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionCard,
  TileMap,
  type ChartLegendItem,
  type TileMapTile,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { usePlaceRack, type PlaceRackLoad } from './use-place-rack';

/** The five states of a rack place, as the mockup draws them. */
function useRackLegend(): ChartLegendItem[] {
  const t = useMessages();
  return [
    { label: t('inventory.putAway.rack.empty'), swatch: { tone: 'neutral', fill: 'soft' } },
    { label: t('inventory.putAway.rack.partlyUsed'), swatch: { tone: 'blue', fill: 'soft' } },
    { label: t('inventory.putAway.rack.full'), swatch: { tone: 'neutral', fill: 'strong' } },
    { label: t('inventory.putAway.rack.chosen'), swatch: { tone: 'teal', fill: 'strong' } },
    { label: t('inventory.putAway.rack.locked'), swatch: { tone: 'amber', fill: 'soft' } },
  ];
}

type Translate = ReturnType<typeof useMessages>;

/** Locked for count wins over the chosen look, so a place that would refuse the move still says so. */
function tileOf(place: PlaceRack['places'][number], chosenId: string, t: Translate): TileMapTile {
  const isChosen = place.id === chosenId;
  const base = { key: place.id, label: place.code, marked: isChosen };
  if (place.lockedForCount) {
    return { ...base, caption: t('inventory.putAway.rack.count'), tone: 'amber' };
  }
  if (isChosen) {
    return { ...base, caption: t('inventory.putAway.rack.chosen'), tone: 'teal', solid: true };
  }
  if (place.occupancy === 'in_use') {
    return { ...base, caption: t('inventory.putAway.rack.partlyUsed'), tone: 'blue' };
  }
  return { ...base, caption: t('inventory.putAway.rack.empty'), tone: 'neutral' };
}

/** A tile for every place on the rack of the chosen place. */
function RackTiles(props: {
  places: PlaceRack['places'];
  chosenId: string;
  legend: ChartLegendItem[];
}) {
  const t = useMessages();
  return (
    <TileMap
      aria-label={t('inventory.putAway.rack.grid')}
      tiles={props.places.map((place) => tileOf(place, props.chosenId, t))}
      legend={props.legend}
    />
  );
}

/** What stands in for the tiles until a rack is loaded: the hint, the wait, the failure or the no-rack note. */
function RackNotice(props: { load: PlaceRackLoad; onRetry: () => void }) {
  const t = useMessages();
  const { load } = props;
  if (load.kind === 'loading') {
    return <LoadingState />;
  }
  if (load.kind === 'failed') {
    return <ErrorState titleKey="inventory.putAway.rack.error" onRetry={props.onRetry} />;
  }
  const hasNoRack = load.kind === 'ready' && load.rack.rack === null;
  return (
    <p className="lq-section-note">
      {t(hasNoRack ? 'inventory.putAway.rack.none' : 'inventory.putAway.rack.hint')}
    </p>
  );
}

function RackBody(props: {
  load: PlaceRackLoad;
  chosenId: string | null;
  legend: ChartLegendItem[];
  onRetry: () => void;
}) {
  const t = useMessages();
  const { load, chosenId, legend } = props;
  if (load.kind === 'ready' && load.rack.rack !== null && chosenId !== null) {
    return <RackTiles places={load.rack.places} chosenId={chosenId} legend={legend} />;
  }
  return (
    <>
      <RackNotice load={load} onRetry={props.onRetry} />
      <TileMap aria-label={t('inventory.putAway.rack.grid')} tiles={[]} legend={legend} />
    </>
  );
}

export interface PutAwaySideColumnProps {
  api: InventoryReadApi;
  /** The place of the row whose Change was used last, while that row is still chosen; null otherwise. */
  placeId: string | null;
  /** Changes after each put-away, so the rack shown is read again. */
  refreshToken: number;
}

/**
 * The right card, as the mockup draws it: the rack of the chosen place (its hint and an empty
 * grid until a place is chosen), the forklift queue (nothing yet) and the handheld flow, which is
 * not built.
 */
export function PutAwaySideColumn({ api, placeId, refreshToken }: PutAwaySideColumnProps) {
  const t = useMessages();
  const legend = useRackLegend();
  const rack = usePlaceRack(api, placeId, refreshToken);
  const shown = rack.state.kind === 'ready' ? rack.state.rack.rack : null;
  return (
    <SectionCard
      title={
        shown === null
          ? t('inventory.putAway.rack.title')
          : t('inventory.putAway.rack.heading', { code: shown.code })
      }
      headerEnd={shown?.parentName}
    >
      <RackBody load={rack.state} chosenId={placeId} legend={legend} onRetry={rack.retry} />
      <SectionCard variant="inset" title={t('inventory.putAway.forklift.title')}>
        <EmptyState kind="nothing-yet" titleKey="inventory.putAway.forklift.empty" compact />
      </SectionCard>
      <p className="lq-section-note">{t('inventory.putAway.handheld')}</p>
    </SectionCard>
  );
}
