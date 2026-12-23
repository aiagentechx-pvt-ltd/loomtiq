import { useState } from 'react';
import {
  Button,
  DisabledReason,
  FormSection,
  HeldCommandNotice,
  InlineAlert,
  TextField,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ReceiptRow, type ReceiptRowProps } from './finished-goods-rows';
import type { PlaceFinder } from './use-place-search';
import {
  hasTooManyVariants,
  useReceiveFinishedGoods,
  type ReceiveFinishedGoodsOptions,
  type ReceiveFormState,
} from './use-receive-finished-goods';

export interface FinishedGoodsScreenProps extends ReceiveFinishedGoodsOptions {
  /** The items a typed text finds. The host runs the search. */
  findItems: ReceiptRowProps['findItems'];
  findPlaces: PlaceFinder;
}

function SubmitButton({ form }: { form: ReceiveFormState }) {
  const t = useMessages();
  if (hasTooManyVariants(form.draft.item)) {
    return (
      <DisabledReason primary reason={t('inventory.finishedGoods.tooManyVariants')}>
        {t('inventory.finishedGoods.confirm')}
      </DisabledReason>
    );
  }
  return (
    <Button primary busy={form.isBusy} onClick={() => void form.submit()}>
      {t('inventory.finishedGoods.confirm')}
    </Button>
  );
}

function ReceiptForm({
  onReceiveMore,
  ...props
}: FinishedGoodsScreenProps & { onReceiveMore: () => void }) {
  const t = useMessages();
  const form = useReceiveFinishedGoods(props);
  if (form.isPosted) {
    return (
      <>
        <InlineAlert tone="success" title={t('inventory.finishedGoods.done')} />
        <Button onClick={onReceiveMore}>{t('inventory.finishedGoods.another')}</Button>
      </>
    );
  }
  return (
    <>
      <HeldCommandNotice
        offer={form.offer}
        subject={form.heldJobCode}
        isBusy={form.isBusy}
        onSendAgain={() => void form.submit()}
        onDrop={form.drop}
      />
      <FormSection titleKey="inventory.finishedGoods.heading">
        <TextField
          labelKey="inventory.finishedGoods.job"
          name="jobCode"
          value={form.draft.jobCode}
          error={form.problems.job}
          disabled={form.isLocked}
          required
          onChange={(jobCode) => {
            form.change({ jobCode });
          }}
        />
        <ReceiptRow
          form={form}
          findItems={props.findItems}
          findPlaces={props.findPlaces}
          groupTypeKey={props.groupTypeKey}
        />
      </FormSection>
      {form.failure === null ? null : <InlineAlert tone="error" title={form.failure} />}
      <div className="lq-sticky-actions">
        <SubmitButton form={form} />
      </div>
    </>
  );
}

/** A supervisor receives finished goods from a production job into a place, as one production report. */
export function FinishedGoodsScreen(props: FinishedGoodsScreenProps) {
  // Each round is a fresh form, so its draft, problems and command id start clean.
  const [round, setRound] = useState(1);
  return (
    <ReceiptForm
      key={round}
      {...props}
      onReceiveMore={() => {
        setRound(round + 1);
      }}
    />
  );
}
