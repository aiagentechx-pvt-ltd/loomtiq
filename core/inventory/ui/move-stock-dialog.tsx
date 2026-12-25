import { useState } from 'react';
import { subtractDecimal } from '@loomtiq/decimal';
import {
  ErrorState,
  FormDialog,
  InlineAlert,
  QuantityField,
  quantityText,
  Select,
  Stack,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { lineTitle } from './line-title';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
import type { StockMover, StockToMove } from './use-move-stock';

/** What goes: everything in a handling unit, or the part of loose stock the person enters. */
function AmountToMove({
  stock: { line, unit },
  quantity,
  isLocked,
  onChange,
}: {
  stock: StockToMove;
  quantity: string;
  isLocked: boolean;
  onChange: (quantity: string) => void;
}) {
  const t = useMessages();
  if (line.handlingUnit !== null) {
    const parent = unit?.parent ?? null;
    return (
      <p className="lq-section-note">
        {t('inventory.detail.move.wholeUnit', { code: line.handlingUnit.code })}
        {parent === null
          ? null
          : ` ${t('inventory.detail.move.leavesUnit', { code: parent.code })}`}
      </p>
    );
  }
  const { unit: unitCode } = line.onHand;
  return (
    <>
      <QuantityField
        labelKey="inventory.detail.move.quantity"
        name="quantity"
        required
        value={quantity}
        unitId={unitCode}
        units={[{ value: unitCode, label: unitSymbol(unitCode) }]}
        readOnly={isLocked}
        onChange={onChange}
      />
      <p className="lq-field-hint">
        {t('inventory.detail.move.onHand', {
          onHand: quantityText(line.onHand),
          reserved: quantityText(line.reserved),
        })}
      </p>
    </>
  );
}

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
  mover: StockMover;
  stock: StockToMove;
  findPlaces: PlaceFinder;
}

/**
 * Moves the stock of one line to another place. While a sent move has no answer the fields are
 * locked, and Move sends the same one again.
 */
export function MoveStockDialog({ mover, stock, findPlaces }: MoveStockDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [quantity, setQuantity] = useState(() =>
    subtractDecimal(line.onHand.value, line.reserved?.value ?? '0'),
  );
  const [toLocationId, setToLocationId] = useState('');
  const isLocked = mover.isBusy || mover.held !== null;
  return (
    <FormDialog
      open
      title={t('inventory.detail.move.title', { name: lineTitle(line) })}
      confirmLabel={t('inventory.detail.move')}
      confirmDisabled={toLocationId === ''}
      busy={mover.isBusy}
      onConfirm={() => void mover.confirm(stock, { quantity: quantity.trim(), toLocationId })}
      onCancel={mover.close}
    >
      <Stack gap="small">
        {mover.outcome?.kind === 'failed' ? (
          <InlineAlert tone="error" title={mover.outcome.words} />
        ) : null}
        <AmountToMove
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
