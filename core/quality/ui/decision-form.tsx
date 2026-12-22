import { useState } from 'react';
import {
  decideDispositionSchema,
  type DecideDispositionInput,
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
  useHeldCommand,
  useIntentCommandId,
  type ChoiceTileItem,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import {
  dispositionOptions,
  isDecidable,
  type DecidableChoice,
  type DispositionChoice,
} from './disposition-options';
import type { DecisionFailure, QualityDecisionApi } from './quality-read-api';

export interface DecisionFormProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  choice: DecidableChoice;
  onChoiceChange: (choice: DecidableChoice) => void;
  /** Why Release is turned off, or null when it may be sent. The server still has the last word. */
  releaseBlockedWords: string | null;
  onDecided: (result: DispositionResult) => void;
}

/** The remarks box: the contract names it `reason`. */
const REASON_FIELD = 'reason';

/** What the last decision left to say: at the remarks when the reason is wrong, else above the button. */
function useDecisionNotice() {
  const [remarksError, setRemarksError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);

  function clearErrors() {
    setRemarksError(undefined);
    setFailure(null);
  }

  function showRefusal(refusal: DecisionFailure) {
    const words = refusalSentence(refusal);
    if (refusal.fields?.[0]?.field === REASON_FIELD) {
      setRemarksError(words);
    } else {
      setFailure(words);
    }
  }

  return { remarksError, setRemarksError, failure, setFailure, clearErrors, showRefusal };
}

/** Sends one decision. The command is kept until the server judges it; a refusal frees its id. */
function useDecision({
  api,
  row,
  onDecided,
}: Pick<DecisionFormProps, 'api' | 'row' | 'onDecided'>) {
  const [remarks, setRemarks] = useState('');
  const notice = useDecisionNotice();
  const [decidedChoice, setDecidedChoice] = useState<DecidableChoice | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<DecideDispositionInput>();

  async function submit(choice: DecidableChoice) {
    if (held !== null) {
      await decide(held);
      return;
    }
    notice.clearErrors();
    const command = decideDispositionSchema.safeParse({
      commandId: intent.commandIdFor(choice),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      action: choice,
      reason: remarks.trim() === '' ? null : remarks,
    });
    if (!command.success) {
      notice.setRemarksError(command.error.issues[0]?.message);
      return;
    }
    await decide(command.data);
  }

  async function decide(command: DecideDispositionInput) {
    notice.clearErrors();
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.decide(sent));
      intent.finish();
      if (outcome.ok) {
        setDecidedChoice(command.action);
        onDecided(outcome.result);
      } else {
        notice.showRefusal(outcome.failure);
      }
    } catch (error) {
      notice.setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    remarks,
    setRemarks,
    remarksError: notice.remarksError,
    clearErrors: notice.clearErrors,
    failure: notice.failure,
    decidedChoice,
    isBusy,
    isLocked: isBusy || held !== null,
    submit,
  };
}

interface SubmitButtonProps {
  isRejecting: boolean;
  /** Why the button is turned off, or null. */
  blockedWords: string | null;
  isBusy: boolean;
  onSubmit: () => void;
}

/** The one primary button: Release or Confirm reject, turned off with its reason when the result forbids it. */
function SubmitButton({ isRejecting, blockedWords, isBusy, onSubmit }: SubmitButtonProps) {
  const t = useMessages();
  if (blockedWords !== null) {
    return (
      <DisabledReason primary reason={blockedWords}>
        {t('quality.disposition.release')}
      </DisabledReason>
    );
  }
  return (
    <Button primary onClick={onSubmit} disabled={isBusy}>
      {t(isRejecting ? 'quality.disposition.confirmReject' : 'quality.disposition.release')}
    </Button>
  );
}

interface ChoiceItemsInput {
  t: ReturnType<typeof useMessages>;
  quantity: string;
  releaseBlockedWords: string | null;
  isLocked: boolean;
}

/** The five tiles. A blocked Release says why in place of what it would do. */
function choiceItems({ t, quantity, releaseBlockedWords, isLocked }: ChoiceItemsInput) {
  return dispositionOptions.map((option): ChoiceTileItem<DispositionChoice> => ({
    key: option.choice,
    title: t(option.titleKey),
    description:
      option.choice === 'release' && releaseBlockedWords !== null
        ? releaseBlockedWords
        : t(option.descriptionKey, { quantity }),
    disabled: isLocked || !isDecidable(option.choice),
  }));
}

/** The Disposition card: the choice, the remarks, and one button that carries the choice out. */
export function DecisionForm({
  choice,
  onChoiceChange,
  releaseBlockedWords,
  ...decisionProps
}: DecisionFormProps) {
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
  const isRejecting = choice === 'reject';
  const isReleaseBlocked = choice === 'release' && releaseBlockedWords !== null;
  return (
    <SectionCard title={t('quality.disposition.card')}>
      <ChoiceTiles
        aria-label={t('quality.disposition.card')}
        items={choiceItems({ t, quantity, releaseBlockedWords, isLocked: decision.isLocked })}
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
        disabled={decision.isLocked}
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
        <SubmitButton
          isRejecting={isRejecting}
          blockedWords={isReleaseBlocked ? releaseBlockedWords : null}
          isBusy={decision.isBusy}
          onSubmit={() => void decision.submit(choice)}
        />
      </div>
    </SectionCard>
  );
}
