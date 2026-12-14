import {
  Checkbox,
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  Stack,
  type LookupOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StockCountApi } from './stock-count-api';
import { useOpenCount, type CountablePlaceOption } from './use-open-count';

export interface OpenCountDialogProps {
  api: StockCountApi;
  loadPlaces: () => Promise<readonly CountablePlaceOption[]>;
  onClose: () => void;
  /** Runs once the count is opened, before the dialog closes. */
  onOpened: () => void;
}

function PlaceChoices({
  options,
  picked,
  onToggle,
}: {
  options: readonly LookupOption[];
  picked: ReadonlySet<string>;
  onToggle: (placeId: string) => void;
}) {
  const t = useMessages();
  return (
    <fieldset className="lq-field">
      <legend className="lq-field-label">{t('inventory.stockCount.open.places')}</legend>
      <Stack gap="small">
        {options.map((place) => (
          <Checkbox
            key={place.value}
            aria-label={t('inventory.stockCount.open.place', { code: place.label })}
            checked={picked.has(place.value)}
            onChange={() => {
              onToggle(place.value);
            }}
          >
            {place.label}
          </Checkbox>
        ))}
      </Stack>
      <p className="lq-field-hint">{t('inventory.stockCount.open.freezeHint')}</p>
    </fieldset>
  );
}

/** Chooses places and whether the count is blind, then opens it with a freeze on the scope. */
export function OpenCountDialog({ api, loadPlaces, onClose, onOpened }: OpenCountDialogProps) {
  const t = useMessages();
  const open = useOpenCount({ api, loadPlaces, onOpened });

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
      {open.places.kind === 'loading' ? <LoadingState /> : null}
      {open.places.kind === 'failed' ? (
        <ErrorState
          titleKey="inventory.stockCount.open.error.loadPlaces"
          onRetry={open.retryPlaces}
        />
      ) : null}
      {open.places.kind === 'ready' ? (
        <PlaceChoices
          options={[...open.places.options]}
          picked={open.picked}
          onToggle={open.togglePlace}
        />
      ) : null}
      <Checkbox
        checked={open.blind}
        onChange={(checked) => {
          open.setBlind(checked);
        }}
      >
        {t('inventory.stockCount.open.blind')}
      </Checkbox>
    </FormDialog>
  );
}
