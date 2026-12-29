import { useState } from 'react';
import {
  FormDialog,
  HeldCommandNotice,
  InlineAlert,
  QuantityField,
  Select,
  Stack,
  quantityText,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { startingQuantityOf } from './amount-to-change';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
import { useReturnFromProduction } from './use-return-from-production';

export interface ReturnFromProductionDialogProps {
  stock: ChosenStock;
  commands: Pick<InventoryCommandApi, 'returnFromProduction'>;
  unitCommands: Pick<HandlingUnitApi, 'returnUnitsFromProduction'>;
  findPlaces: PlaceFinder;
  onClose: () => void;
  onReturned: (name: string) => void;
}

function ReturnAmount({
  stock,
  quantity,
  isLocked,
  onChange,
}: {
  stock: ChosenStock;
  quantity: string;
  isLocked: boolean;
  onChange: (quantity: string) => void;
}) {
  const t = useMessages();
  const { line } = stock;
  if (line.handlingUnit !== null) {
    return (
      <p className="lq-section-note">
        {t('inventory.movementList.returnWholeUnit', { code: line.handlingUnit.code })}
      </p>
    );
  }
  const { unit: unitCode } = line.onHand;
  return (
    <>
      <QuantityField
        labelKey="inventory.detail.quantity"
        name="quantity"
        required
        value={quantity}
        unitId={unitCode}
        units={[{ value: unitCode, label: unitSymbol(unitCode) }]}
        readOnly={isLocked}
        onChange={onChange}
      />
      <p className="lq-field-hint">
        {t('inventory.detail.quantityHint', {
          onHand: quantityText(line.onHand),
          reserved: quantityText(line.reserved),
        })}
      </p>
    </>
  );
}

function ReturnPlace({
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
    <>
      <label className="lq-field-label" htmlFor="return-stock-place">
        {t('inventory.movementList.returnTo')}
      </label>
      <Select
        id="return-stock-place"
        aria-label={t('inventory.movementList.returnTo')}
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
    </>
  );
}

/** Returns stock from a production place to a bin, in one movement. */
export function ReturnFromProductionDialog({
  stock,
  commands,
  unitCommands,
  findPlaces,
  onClose,
  onReturned,
}: ReturnFromProductionDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [quantity, setQuantity] = useState(() => startingQuantityOf(line));
  const [toLocationId, setToLocationId] = useState('');
  const returning = useReturnFromProduction({ stock, commands, unitCommands, onReturned });

  return (
    <FormDialog
      open
      title={t('inventory.movementList.returnTitle', { name: lineTitle(line) })}
      confirmLabel={t('inventory.movementList.return')}
      confirmDisabled={toLocationId === '' && returning.held === null}
      busy={returning.busy}
      onConfirm={() => void returning.sendReturn(quantity, toLocationId)}
      onCancel={() => {
        if (returning.busy) return;
        onClose();
      }}
    >
      <Stack gap="small">
        <HeldCommandNotice
          offer={returning.offer}
          isBusy={returning.busy}
          onSendAgain={() => void returning.sendReturn(quantity, toLocationId)}
          onDrop={returning.drop}
        />
        {returning.failure ? <InlineAlert tone="error" title={returning.failure} /> : null}
        <ReturnAmount
          stock={stock}
          quantity={quantity}
          isLocked={returning.isLocked}
          onChange={setQuantity}
        />
        <ReturnPlace
          findPlaces={findPlaces}
          placeId={toLocationId}
          isLocked={returning.isLocked}
          onChange={setToLocationId}
        />
      </Stack>
    </FormDialog>
  );
}
