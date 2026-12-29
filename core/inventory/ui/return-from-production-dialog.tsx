import { useState } from 'react';
import type { MoveHandlingUnitsCommand, ReturnFromProductionCommand } from '@loomtiq/contracts';
import {
  branchPlainDate,
  FormDialog,
  InlineAlert,
  QuantityField,
  Select,
  Stack,
  quantityText,
  unitSymbol,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { startingQuantityOf } from './amount-to-change';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';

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

async function postReturn(input: {
  stock: ChosenStock;
  quantity: string;
  toLocationId: string;
  businessDate: string;
  commandId: string;
  commands: Pick<InventoryCommandApi, 'returnFromProduction'>;
  unitCommands: Pick<HandlingUnitApi, 'returnUnitsFromProduction'>;
}) {
  const { stock, quantity, toLocationId, businessDate, commandId, commands, unitCommands } = input;
  const { line } = stock;
  if (line.handlingUnit !== null) {
    const command: MoveHandlingUnitsCommand = {
      commandId,
      businessDate,
      sourceDocument: null,
      lines: [{ handlingUnitId: line.handlingUnit.id, toLocationId }],
    };
    await unitCommands.returnUnitsFromProduction(command);
    return;
  }
  const command: ReturnFromProductionCommand = {
    commandId,
    businessDate,
    sourceDocument: null,
    lines: [
      {
        stockKeyId: line.stockKeyId,
        quantity: { value: quantity.trim(), unit: line.onHand.unit },
        toLocationId,
      },
    ],
  };
  await commands.returnFromProduction(command);
}

function useReturnSend({
  stock,
  commands,
  unitCommands,
  onReturned,
}: Pick<ReturnFromProductionDialogProps, 'stock' | 'commands' | 'unitCommands' | 'onReturned'>) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function sendReturn(quantity: string, toLocationId: string) {
    if (toLocationId === '') return;
    setBusy(true);
    setFailure(null);
    const { line } = stock;
    const intent =
      line.handlingUnit === null
        ? `return-line:${line.stockKeyId}:${quantity}:${toLocationId}`
        : `return-unit:${line.handlingUnit.id}:${toLocationId}`;
    try {
      await postReturn({
        stock,
        quantity,
        toLocationId,
        businessDate: branchPlainDate(new Date(), timeZone),
        commandId: ids.commandIdFor(intent),
        commands,
        unitCommands,
      });
      ids.finish();
      onReturned(lineTitle(line));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : t('inventory.movementList.returnFailed'));
    } finally {
      setBusy(false);
    }
  }

  return { busy, failure, sendReturn };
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
  const { busy, failure, sendReturn } = useReturnSend({
    stock,
    commands,
    unitCommands,
    onReturned,
  });

  return (
    <FormDialog
      open
      title={t('inventory.movementList.returnTitle', { name: lineTitle(line) })}
      confirmLabel={t('inventory.movementList.return')}
      confirmDisabled={toLocationId === ''}
      busy={busy}
      onConfirm={() => void sendReturn(quantity, toLocationId)}
      onCancel={onClose}
    >
      <Stack gap="small">
        {failure ? <InlineAlert tone="error" title={failure} /> : null}
        <ReturnAmount stock={stock} quantity={quantity} isLocked={busy} onChange={setQuantity} />
        <ReturnPlace
          findPlaces={findPlaces}
          placeId={toLocationId}
          isLocked={busy}
          onChange={setToLocationId}
        />
      </Stack>
    </FormDialog>
  );
}
