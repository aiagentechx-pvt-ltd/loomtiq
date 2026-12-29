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

/** A warning the host puts on the move dialog. The dialog shows the text and does not interpret it. */
export interface MoveWarning {
  text: string;
  /** When true, the first press of Move only asks again; the second press sends the move. */
  confirmAgain: boolean;
}

export interface MoveStockDialogProps {
  changer: StockChanger;
  stock: ChosenStock;
  findPlaces: PlaceFinder;
  /** Without it the dialog is the same as before this warning existed. */
  warning?: MoveWarning;
}

/**
 * Moves the stock of one line to another place. While a sent move has no answer the fields are
 * locked, and Move sends the same one again.
 */
export function MoveStockDialog({ changer, stock, findPlaces, warning }: MoveStockDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [quantity, setQuantity] = useState(() => startingQuantityOf(line));
  const [toLocationId, setToLocationId] = useState('');
  const [confirmedAgain, setConfirmedAgain] = useState(false);
  const isLocked = changer.isBusy || changer.unanswered !== null;
  const asksAgain = warning?.confirmAgain === true && !confirmedAgain;
  const confirmLabel =
    warning?.confirmAgain === true && confirmedAgain
      ? t('inventory.detail.move.confirm')
      : t('inventory.detail.move');

  function confirmMove() {
    if (asksAgain) {
      setConfirmedAgain(true);
      return;
    }
    void changer.confirm(stock, { action: 'move', quantity: quantity.trim(), toLocationId });
  }

  return (
    <FormDialog
      open
      title={t('inventory.detail.move.title', { name: lineTitle(line) })}
      confirmLabel={confirmLabel}
      confirmDisabled={toLocationId === ''}
      busy={changer.isBusy}
      onConfirm={confirmMove}
      onCancel={changer.close}
    >
      <Stack gap="small">
        {warning ? <InlineAlert tone="warning" title={warning.text} /> : null}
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
