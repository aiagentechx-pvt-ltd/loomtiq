import { Checkbox, ErrorState, FormDialog, InlineAlert, Select, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StockCountApi } from './stock-count-api';
import { useOpenCount } from './use-open-count';
import type { PlaceFinder } from './use-place-search';

export interface OpenCountDialogProps {
  api: StockCountApi;
  findPlaces: PlaceFinder;
  onClose: () => void;
  /** Runs once the count is opened, before the dialog closes. */
  onOpened: () => void;
}

function ChosenPlaces({
  picked,
  isLocked,
  onRemove,
}: {
  picked: ReadonlyMap<string, string>;
  isLocked: boolean;
  onRemove: (placeId: string) => void;
}) {
  const t = useMessages();
  return (
    <Stack gap="small">
      {[...picked].map(([placeId, code]) => (
        <Checkbox
          key={placeId}
          aria-label={t('inventory.stockCount.open.place', { code })}
          checked
          disabled={isLocked}
          onChange={() => {
            onRemove(placeId);
          }}
        >
          {code}
        </Checkbox>
      ))}
    </Stack>
  );
}

/** Chooses places and whether the count is blind, then opens it with a freeze on the scope. */
export function OpenCountDialog({ api, findPlaces, onClose, onOpened }: OpenCountDialogProps) {
  const t = useMessages();
  const open = useOpenCount({ api, findPlaces, onOpened });

  return (
    <FormDialog
      open
      title={t('inventory.stockCount.open.title')}
      confirmLabel={t('inventory.stockCount.open.confirm')}
      confirmDisabled={!open.canConfirm}
      busy={open.isBusy}
      onConfirm={() => void open.confirm()}
      onCancel={onClose}
    >
      {open.failure === null ? null : <InlineAlert tone="error" title={open.failure} />}
      <fieldset className="lq-field">
        <legend className="lq-field-label">{t('inventory.stockCount.open.places')}</legend>
        <Stack gap="small">
          <Select
            aria-label={t('inventory.stockCount.open.addPlace')}
            placeholder={t('inventory.stockCount.open.addPlace')}
            options={open.places.options}
            disabled={open.isLocked}
            loading={open.places.loading}
            hasMore={open.places.hasMore}
            onSearch={open.places.search}
            onLoadMore={open.places.loadMore}
            onChange={open.addPlace}
          />
          {open.places.failed ? (
            <ErrorState
              titleKey="inventory.stockCount.open.error.loadPlaces"
              onRetry={() => {
                open.places.search('');
              }}
            />
          ) : null}
          <ChosenPlaces picked={open.picked} isLocked={open.isLocked} onRemove={open.removePlace} />
        </Stack>
        <p className="lq-field-hint">{t('inventory.stockCount.open.freezeHint')}</p>
      </fieldset>
      <Checkbox
        checked={open.blind}
        disabled={open.isLocked}
        onChange={(checked) => {
          open.setBlind(checked);
        }}
      >
        {t('inventory.stockCount.open.blind')}
      </Checkbox>
    </FormDialog>
  );
}
