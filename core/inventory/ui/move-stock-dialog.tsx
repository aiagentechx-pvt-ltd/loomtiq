import { useState } from 'react';
import {
  ConfirmDialog,
  ErrorState,
  FormDialog,
  InlineAlert,
  Select,
  Stack,
} from '@loomtiq/ui/form';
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
  /** When true, Move opens a confirmation, and only that confirmation sends the move. */
  confirmAgain: boolean;
}

export interface MoveStockDialogProps {
  changer: StockChanger;
  stock: ChosenStock;
  findPlaces: PlaceFinder;
  /** Without it the dialog is the same as before this warning existed. */
  warning?: MoveWarning;
  /** False while the host is still reading the warning. Move stays off until then. */
  warningReady?: boolean;
}

function MoveFields({
  changer,
  stock,
  findPlaces,
  warning,
  quantity,
  toLocationId,
  isLocked,
  onQuantity,
  onPlace,
}: {
  changer: StockChanger;
  stock: ChosenStock;
  findPlaces: PlaceFinder;
  warning: MoveWarning | undefined;
  quantity: string;
  toLocationId: string;
  isLocked: boolean;
  onQuantity: (quantity: string) => void;
  onPlace: (placeId: string) => void;
}) {
  return (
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
        onChange={onQuantity}
      />
      <PlaceToMoveTo
        findPlaces={findPlaces}
        placeId={toLocationId}
        isLocked={isLocked}
        onChange={onPlace}
      />
    </Stack>
  );
}

/** The second confirmation. Focus starts on Cancel, and only Confirm move sends. */
function MoveAgainDialog({
  open,
  name,
  text,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  name: string;
  text: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      danger
      busy={busy}
      titleKey="inventory.detail.move.title"
      titleVars={{ name }}
      body={text}
      confirmKey="inventory.detail.move.confirm"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Moves the stock of one line to another place. While a sent move has no answer the fields are
 * locked, and Move sends the same one again.
 */
export function MoveStockDialog({
  changer,
  stock,
  findPlaces,
  warning,
  warningReady = true,
}: MoveStockDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [quantity, setQuantity] = useState(() => startingQuantityOf(line));
  const [toLocationId, setToLocationId] = useState('');
  const [askingAgain, setAskingAgain] = useState(false);
  const isLocked = changer.isBusy || changer.unanswered !== null;
  const asksAgain = warning?.confirmAgain === true;

  function sendMove() {
    void changer.confirm(stock, { action: 'move', quantity: quantity.trim(), toLocationId });
  }

  return (
    <>
      <FormDialog
        open
        title={t('inventory.detail.move.title', { name: lineTitle(line) })}
        confirmLabel={t('inventory.detail.move')}
        confirmDisabled={toLocationId === '' || !warningReady}
        busy={changer.isBusy}
        onConfirm={() => (asksAgain ? setAskingAgain(true) : sendMove())}
        onCancel={changer.close}
      >
        <MoveFields
          changer={changer}
          stock={stock}
          findPlaces={findPlaces}
          warning={warning}
          quantity={quantity}
          toLocationId={toLocationId}
          isLocked={isLocked}
          onQuantity={setQuantity}
          onPlace={setToLocationId}
        />
      </FormDialog>
      {asksAgain && warning ? (
        <MoveAgainDialog
          open={askingAgain}
          name={lineTitle(line)}
          text={warning.text}
          busy={changer.isBusy}
          onConfirm={() => {
            setAskingAgain(false);
            sendMove();
          }}
          onCancel={() => setAskingAgain(false)}
        />
      ) : null}
    </>
  );
}
