import { useState } from 'react';
import { FormDialog, InlineAlert, Select, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { LooseQuantity, startingQuantityOf, type LooseQuantityProps } from './amount-to-change';
import { lineTitle } from './line-title';
import type { ChosenStock } from './stock-change-commands';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
import type { Returner, ReturnPlace } from './use-return-from-production';

export interface ReturnFromProductionDialogProps {
  returner: Returner;
  stock: ChosenStock;
  findPlaces: PlaceFinder;
}

function ReturnAmount({ line, ...quantityProps }: LooseQuantityProps) {
  const t = useMessages();
  if (line.handlingUnit === null) return <LooseQuantity line={line} {...quantityProps} />;
  return (
    <p className="lq-section-note">
      {t('inventory.movementList.returnWholeUnit', { code: line.handlingUnit.code })}
    </p>
  );
}

function ReturnPlaceField({
  findPlaces,
  place,
  isLocked,
  onChange,
}: {
  findPlaces: PlaceFinder;
  place: ReturnPlace | null;
  isLocked: boolean;
  onChange: (place: ReturnPlace) => void;
}) {
  const t = useMessages();
  const places = usePlaceSearch(findPlaces, place?.id);
  return (
    <>
      <label className="lq-field-label" htmlFor="return-stock-place">
        {t('inventory.movementList.returnTo')}
      </label>
      <Select
        id="return-stock-place"
        aria-label={t('inventory.movementList.returnTo')}
        placeholder={t('inventory.detail.move.choosePlace')}
        value={place?.id}
        options={places.options}
        disabled={isLocked}
        loading={places.loading}
        hasMore={places.hasMore}
        onSearch={places.search}
        onLoadMore={places.loadMore}
        onChange={(id) => {
          const chosen = places.options.find((option) => option.value === id);
          if (chosen !== undefined) onChange({ id, name: chosen.label });
        }}
      />
    </>
  );
}

/** Returns stock from a production place to a bin, in one movement. */
export function ReturnFromProductionDialog({
  returner,
  stock,
  findPlaces,
}: ReturnFromProductionDialogProps) {
  const t = useMessages();
  const { line } = stock;
  const [quantity, setQuantity] = useState(() => startingQuantityOf(line));
  const [place, setPlace] = useState<ReturnPlace | null>(null);
  const isLocked = returner.isBusy || returner.unanswered !== null;

  return (
    <FormDialog
      open
      title={t('inventory.movementList.returnTitle', { name: lineTitle(line) })}
      confirmLabel={t('inventory.movementList.return')}
      confirmDisabled={place === null}
      busy={returner.isBusy}
      onConfirm={() => {
        if (place !== null) void returner.confirm(stock, quantity, place);
      }}
      onCancel={returner.close}
    >
      <Stack gap="small">
        {returner.outcome?.kind === 'failed' ? (
          <InlineAlert tone="error" title={returner.outcome.words} />
        ) : null}
        <ReturnAmount line={line} quantity={quantity} isLocked={isLocked} onChange={setQuantity} />
        <ReturnPlaceField
          findPlaces={findPlaces}
          place={place}
          isLocked={isLocked}
          onChange={setPlace}
        />
      </Stack>
    </FormDialog>
  );
}
