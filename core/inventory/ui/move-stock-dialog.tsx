import { useState } from 'react';
import { ErrorState, FormDialog, InlineAlert, Select, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { AmountToChange, startingQuantityOf } from './amount-to-change';
import { lineTitle } from './line-title';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
import type { ChosenStock } from './stock-change-commands';
import type { StockChanger } from './use-stock-change';

function PlaceToMoveTo({
  findPlaces,
  placeId,
  isLocked,
  onChange,
}: {
  findPlaces: PlaceFinder;
  placeId: string;
  isLocked: boolean;
  onChange: (placeId: string) => void;
}) {
  const t = useMessages();
  const places = usePlaceSearch(findPlaces, placeId === '' ? undefined : placeId);
  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor="move-stock-place">
        {t('inventory.detail.move.place')}
      </label>
      <Select
        id="move-stock-place"
        aria-label={t('inventory.detail.move.place')}
        placeholder={t('inventory.detail.move.choosePlace')}
        value={placeId === '' ? undefined : placeId}
        options={places.options}
        disabled={isLocked}
        loading={places.loading}
        hasMore={places.hasMore}
        onSearch={places.search}
        onLoadMore={places.loadMore}
        onChange={onChange}
      />
      {places.failed ? (
        <ErrorState
          titleKey="inventory.detail.move.error.places"
          onRetry={() => places.search('')}
        />
      ) : null}
    </div>
  );
}

export interface MoveStockDialogProps {
  changer: StockChanger;
  stock: ChosenStock;
  findPlaces: PlaceFinder;
}

/**
 * Moves the stock of one line to another place. While a sent move has no answer the fields are
 * locked, and Move sends the same one again.
 */
export function MoveStockDialog({ changer, stock, findPlaces }: MoveStockDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [quantity, setQuantity] = useState(() => startingQuantityOf(line));
  const [toLocationId, setToLocationId] = useState('');
  const isLocked = changer.isBusy || changer.unanswered !== null;
  return (
    <FormDialog
      open
      title={t('inventory.detail.move.title', { name: lineTitle(line) })}
      confirmLabel={t('inventory.detail.move')}
      confirmDisabled={toLocationId === ''}
      busy={changer.isBusy}
      onConfirm={() =>
        void changer.confirm(stock, { action: 'move', quantity: quantity.trim(), toLocationId })
      }
      onCancel={changer.close}
    >
      <Stack gap="small">
        {changer.outcome?.kind === 'failed' ? (
          <InlineAlert tone="error" title={changer.outcome.words} />
        ) : null}
        <AmountToChange
          action="move"
          stock={stock}
          quantity={quantity}
          isLocked={isLocked}
          onChange={setQuantity}
        />
        <PlaceToMoveTo
          findPlaces={findPlaces}
          placeId={toLocationId}
          isLocked={isLocked}
          onChange={setToLocationId}
        />
      </Stack>
    </FormDialog>
  );
}
