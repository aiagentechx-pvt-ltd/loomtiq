import { useState } from 'react';
import {
  decideDispositionSchema,
  type DispositionResult,
  type WorklistRow,
} from '@loomtiq/contracts';
import {
  Button,
  ChoiceTiles,
  DisabledReason,
  InlineAlert,
  quantityText,
  SectionCard,
  TextField,
  useIntentCommandId,
  type ChoiceTileItem,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  dispositionOptions,
  isDecidable,
  type DecidableChoice,
  type DispositionChoice,
} from './disposition-options';
import type { QualityDecisionApi } from './quality-read-api';

export interface DecisionFormProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  choice: DecidableChoice;
  onChoiceChange: (choice: DecidableChoice) => void;
  onDecided: (result: DispositionResult) => void;
}

/** Sends one decision. The command id is made once per choice and reused on a retry. */
function useDecision({
  api,
  row,
  onDecided,
}: Pick<DecisionFormProps, 'api' | 'row' | 'onDecided'>) {
  const t = useMessages();
  const [remarks, setRemarks] = useState('');
  const [remarksError, setRemarksError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [decidedChoice, setDecidedChoice] = useState<DecidableChoice | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();

  async function submit(choice: DecidableChoice) {
    setFailure(null);
    const command = decideDispositionSchema.safeParse({
      commandId: intent.commandIdFor(choice),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      action: choice,
      reason: remarks.trim() === '' ? null : remarks,
    });
    if (!command.success) {
      setRemarksError(command.error.issues[0]?.message);
      return;
    }
    setRemarksError(undefined);
    setIsBusy(true);
    try {
      const outcome = await api.decide(command.data);
      if (outcome.ok) {
        setDecidedChoice(choice);
        onDecided(outcome.result);
      } else {
        setFailure(outcome.failure.message);
      }
    } catch {
      setFailure(t('quality.disposition.error.send'));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    remarks,
    setRemarks,
    remarksError,
    clearErrors: () => {
      setRemarksError(undefined);
      setFailure(null);
    },
    failure,
    decidedChoice,
    isBusy,
    submit,
  };
}

/** The Disposition card: the choice, the remarks, and one button that carries the choice out. */
export function DecisionForm({ choice, onChoiceChange, ...decisionProps }: DecisionFormProps) {
  const t = useMessages();
  const decision = useDecision(decisionProps);
  const quantity = quantityText(decisionProps.row.lot.quantity);

  if (decision.decidedChoice !== null) {
    return (
      <p role="status">
        {t(`quality.disposition.${decision.decidedChoice === 'release' ? 'released' : 'rejected'}`)}
      </p>
    );
  }
  const items: ChoiceTileItem<DispositionChoice>[] = dispositionOptions.map((option) => ({
    key: option.choice,
    title: t(option.titleKey),
    description: t(option.descriptionKey, { quantity }),
    disabled: !isDecidable(option.choice),
  }));
  const isRejecting = choice === 'reject';
  return (
    <SectionCard title={t('quality.disposition.card')}>
      <ChoiceTiles
        aria-label={t('quality.disposition.card')}
        items={items}
        value={choice}
        onChange={(next) => {
          // A choice changed while a decision is on its way would label a result it did not send.
          if (decision.isBusy || !isDecidable(next)) return;
          decision.clearErrors();
          onChoiceChange(next);
        }}
      />
      <TextField
        name="remarks"
        labelKey={isRejecting ? 'quality.disposition.reason' : 'quality.disposition.remarks'}
        value={decision.remarks}
        onChange={decision.setRemarks}
        {...(decision.remarksError === undefined ? {} : { error: decision.remarksError })}
        multiline
        required={isRejecting}
        optional={!isRejecting}
      />
      {decision.failure ? <InlineAlert tone="error" title={decision.failure} /> : null}
      <div className="lq-sticky-actions">
        <DisabledReason reason={t('quality.disposition.saveDraft.reason')}>
          {t('quality.disposition.saveDraft')}
        </DisabledReason>
        <Button primary onClick={() => void decision.submit(choice)} disabled={decision.isBusy}>
          {t(isRejecting ? 'quality.disposition.confirmReject' : 'quality.disposition.release')}
        </Button>
      </div>
    </SectionCard>
  );
}
