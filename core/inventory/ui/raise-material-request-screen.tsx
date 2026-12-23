import { useState } from 'react';
import {
  Button,
  ErrorState,
  FormSection,
  HeldCommandNotice,
  InlineAlert,
  LoadingState,
  LookupSelect,
  PlainDateField,
  TextField,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { RequestableItem } from '@loomtiq/contracts';
import type { RaiseApi } from './material-request-api';
import { LinesTable } from './raise-material-request-table';
import {
  useRaiseMaterialRequest,
  useRequestableItems,
  type RaiseFormState,
} from './use-raise-material-request';

export interface RaiseMaterialRequestScreenProps {
  api: RaiseApi;
  /** Where stock may be issued to. The host loads them, as the read contract has no location list. */
  productionPlaces: readonly SelectOption<string>[];
}

function RaiseHeader({
  form,
  productionPlaces,
}: {
  form: RaiseFormState;
  productionPlaces: readonly SelectOption<string>[];
}) {
  const t = useMessages();
  return (
    <FormSection titleKey="inventory.raise.header">
      <LookupSelect
        labelKey="inventory.raise.place"
        name="toLocationId"
        placeholder={t('inventory.raise.choosePlace')}
        value={form.header.toLocationId}
        options={[...productionPlaces]}
        error={form.problems['toLocationId']}
        disabled={form.isLocked}
        required
        onChange={(toLocationId) => {
          form.changeHeader({ toLocationId });
        }}
      />
      <PlainDateField
        labelKey="inventory.raise.neededBy"
        name="neededBy"
        value={form.header.neededBy}
        error={form.problems['neededBy']}
        disabled={form.isLocked}
        required
        onChange={(date) => {
          form.changeHeader({ neededBy: date ?? '' });
        }}
      />
      <TextField
        labelKey="inventory.raise.note"
        name="note"
        value={form.header.note}
        error={form.problems['note']}
        disabled={form.isLocked}
        optional
        multiline
        onChange={(note) => {
          form.changeHeader({ note });
        }}
      />
    </FormSection>
  );
}

function RaiseForm({
  api,
  productionPlaces,
  items,
  onRaiseAnother,
}: RaiseMaterialRequestScreenProps & {
  items: readonly RequestableItem[];
  onRaiseAnother: () => void;
}) {
  const t = useMessages();
  const form = useRaiseMaterialRequest(api, items);

  if (form.raised !== null) {
    return (
      <>
        <InlineAlert
          tone="success"
          title={t('inventory.raise.done', { number: form.raised.number })}
        />
        <Button onClick={onRaiseAnother}>{t('inventory.raise.another')}</Button>
      </>
    );
  }
  return (
    <>
      <HeldCommandNotice
        offer={form.offer}
        isBusy={form.isBusy}
        onSendAgain={() => void form.raise()}
        onDrop={form.drop}
      />
      <RaiseHeader form={form} productionPlaces={productionPlaces} />
      {form.failure === null ? null : <InlineAlert tone="error" title={form.failure} />}
      <LinesTable form={form} items={items} />
      <div className="lq-sticky-actions">
        <Button primary busy={form.isBusy} onClick={() => void form.raise()}>
          {t('inventory.raise.confirm')}
        </Button>
      </div>
    </>
  );
}

/** A production user raises a material request: the place, the date it is needed and the items. */
export function RaiseMaterialRequestScreen(props: RaiseMaterialRequestScreenProps) {
  // Each round is a fresh form, so its draft, problems and command id start clean.
  const [round, setRound] = useState(1);
  const items = useRequestableItems(props.api);
  if (items.kind === 'loading') {
    return <LoadingState />;
  }
  if (items.kind === 'failed') {
    return <ErrorState titleKey="inventory.raise.error.load" />;
  }
  return (
    <RaiseForm
      key={round}
      {...props}
      items={items.value}
      onRaiseAnother={() => {
        setRound(round + 1);
      }}
    />
  );
}
