import { useState } from 'react';
import {
  decideDispositionSchema,
  type DecideDispositionInput,
  type DispositionResult,
  type InspectionUnitView,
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
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import { cataloguedReceiptRefusalWords } from './receipt-refusal-words';
import {
  actionOf,
  dispositionOptions,
  isDecidable,
  optionOutcome,
  type OutcomeFacts,
  type DecidableChoice,
  type DispositionChoice,
} from './disposition-options';
import { decisionIntentKey, rejectActions } from './partial-release';
import type { DecisionFailure, QualityDecisionApi } from './quality-read-api';
import { UnitActionsTable } from './unit-actions-table';

export interface DecisionFormProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  /** What the inspector chose; null until they choose, when the one the result allows is not picked for them. */
  choice: DecidableChoice | null;
  onChoiceChange: (choice: DecidableChoice) => void;
  /** Why Release is turned off, or null when it may be sent. The server still has the last word. */
  releaseBlockedWords: string | null;
  /** Why Partial release is turned off, or null when it may be chosen. */
  partialBlockedWords: string | null;
  /** The sample units, with the stock keys now rejected (failed units included). */
  units: readonly InspectionUnitView[];
  rejectedStockKeys: readonly string[];
  onRejectToggle: (stockKeyId: string, isRejected: boolean) => void;
  onDecided: (result: DispositionResult) => void;
}

/** The remarks box: the contract names it `reason`. */
const REASON_FIELD = 'reason';

/** What the last decision left to say: at the remarks when the reason is wrong, else above the button. */
function useDecisionNotice() {
  const t = useMessages();
  const [remarksError, setRemarksError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);

  function clearErrors() {
    setRemarksError(undefined);
    setFailure(null);
  }

  function showRefusal(refusal: DecisionFailure) {
    const words = cataloguedReceiptRefusalWords(refusal, t) ?? refusalSentence(refusal);
    if (refusal.fields?.[0]?.field === REASON_FIELD) {
      setRemarksError(words);
    } else {
      setFailure(words);
    }
  }

  return { remarksError, setRemarksError, failure, setFailure, clearErrors, showRefusal };
}

interface DecisionDraftInput {
  commandId: string;
  row: WorklistRow;
  choice: DecidableChoice;
  remarks: string;
  rejectedStockKeys: readonly string[];
}

/** The decide body for what the inspector chose, before the contract checks it. */
function decisionDraft({ commandId, row, choice, remarks, rejectedStockKeys }: DecisionDraftInput) {
  return {
    commandId,
    requestId: row.requestId,
    expectedRequestVersion: row.version,
    action: actionOf(choice),
    reason: remarks.trim() === '' ? null : remarks,
    unitActions: choice === 'partial' ? rejectActions(rejectedStockKeys) : [],
  };
}

/** Sends one decision. The command is kept until the server judges it; a refusal frees its id. */
function useDecision({
  api,
  row,
  onDecided,
  rejectedStockKeys,
}: Pick<DecisionFormProps, 'api' | 'row' | 'onDecided' | 'rejectedStockKeys'>) {
  const [remarks, setRemarks] = useState('');
  const notice = useDecisionNotice();
  const [decidedChoice, setDecidedChoice] = useState<DecidableChoice | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<DecideDispositionInput>();

  async function submit(choice: DecidableChoice) {
    if (held !== null) {
      await decide(held, choice);
      return;
    }
    notice.clearErrors();
    // A changed choice or a changed set of rejected units is a new intent.
    const commandId = intent.commandIdFor(decisionIntentKey(choice, rejectedStockKeys));
    const command = decideDispositionSchema.safeParse(
      decisionDraft({ commandId, row, choice, remarks, rejectedStockKeys }),
    );
    if (!command.success) {
      notice.setRemarksError(command.error.issues[0]?.message);
      return;
    }
    await decide(command.data, choice);
  }

  async function decide(command: DecideDispositionInput, choice: DecidableChoice) {
    notice.clearErrors();
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.decide(sent));
      intent.finish();
      if (outcome.ok) {
        setDecidedChoice(choice);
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

const submitWords = {
  release: 'quality.disposition.release',
  partial: 'quality.disposition.confirmPartial',
  reject: 'quality.disposition.confirmReject',
} as const satisfies Record<DecidableChoice, MessageKey>;

const decidedWords = {
  release: 'quality.disposition.released',
  partial: 'quality.disposition.partiallyReleased',
  reject: 'quality.disposition.rejected',
} as const satisfies Record<DecidableChoice, MessageKey>;

interface SubmitButtonProps {
  choice: DecidableChoice | null;
  /** Why the button is turned off, or null. */
  blockedWords: string | null;
  isBusy: boolean;
  onSubmit: () => void;
}

/** The one primary button: Release or Confirm reject, turned off with its reason when the result forbids it. */
function SubmitButton({ choice, blockedWords, isBusy, onSubmit }: SubmitButtonProps) {
  const t = useMessages();
  if (choice === null) {
    return (
      <DisabledReason primary reason={t('quality.disposition.choose.reason')}>
        {t('quality.disposition.choose')}
      </DisabledReason>
    );
  }
  if (blockedWords !== null) {
    return (
      <DisabledReason primary reason={blockedWords}>
        {t(submitWords[choice])}
      </DisabledReason>
    );
  }
  return (
    <Button primary onClick={onSubmit} disabled={isBusy}>
      {t(submitWords[choice])}
    </Button>
  );
}

interface ChoiceItemsInput extends OutcomeFacts {
  t: ReturnType<typeof useMessages>;
  releaseBlockedWords: string | null;
  partialBlockedWords: string | null;
  isLocked: boolean;
}

/** The five rows. A blocked Release says why in place of what it would do. */
function blockedWordsOf(choice: DispositionChoice, input: ChoiceItemsInput): string | null {
  if (choice === 'release') return input.releaseBlockedWords;
  return choice === 'partial' ? input.partialBlockedWords : null;
}

function choiceItems(input: ChoiceItemsInput) {
  return dispositionOptions.map((option): ChoiceTileItem<DispositionChoice> => {
    const words = blockedWordsOf(option.choice, input);
    // A blocked Release can still be looked at; a blocked Partial release cannot be chosen.
    const isBlocked = option.choice === 'partial' && words !== null;
    const outcome = optionOutcome(option, input);
    // A choice that cannot be made yet has no sentence of what it does, only its reason.
    const sentence = isDecidable(option.choice) ? input.t(outcome.key, outcome.values) : null;
    const reason = sentence === null ? input.t(option.descriptionKey) : words;
    return {
      key: option.choice,
      title: input.t(option.titleKey),
      ...(sentence === null ? {} : { description: sentence }),
      ...(reason === null ? {} : { note: reason }),
      disabled: input.isLocked || !isDecidable(option.choice) || isBlocked,
    };
  });
}

/** What the lot's units are, for the sentences under the choices. */
function outcomeFacts(
  row: WorklistRow,
  units: readonly InspectionUnitView[],
  rejectedCount: number,
): OutcomeFacts {
  return {
    quantity: quantityText(row.lot.quantity),
    unitTotal: Math.max(row.unitCount ?? units.length, rejectedCount),
    rejectedCount,
  };
}

/** Rejecting anything, the whole lot or some units, needs a reason. */
function isReasonNeeded(choice: DecidableChoice | null, rejectedCount: number): boolean {
  return choice === 'reject' || (choice === 'partial' && rejectedCount > 0);
}

interface RemarksFieldProps {
  decision: Pick<
    ReturnType<typeof useDecision>,
    'remarks' | 'setRemarks' | 'remarksError' | 'isLocked'
  >;
  isRejecting: boolean;
  needsReason: boolean;
}

function RemarksField({ decision, isRejecting, needsReason }: RemarksFieldProps) {
  return (
    <TextField
      name="remarks"
      labelKey={isRejecting ? 'quality.disposition.reason' : 'quality.disposition.remarks'}
      value={decision.remarks}
      disabled={decision.isLocked}
      onChange={decision.setRemarks}
      {...(decision.remarksError === undefined ? {} : { error: decision.remarksError })}
      multiline
      required={needsReason}
      optional={!needsReason}
    />
  );
}

/** Why the button is turned off for the chosen Release or Partial release, or null. */
function submitBlockedWordsOf(
  choice: DecidableChoice | null,
  releaseBlockedWords: string | null,
  partialBlockedWords: string | null,
): string | null {
  if (choice === 'release') return releaseBlockedWords;
  return choice === 'partial' ? partialBlockedWords : null;
}

/** The Disposition card: the choice, the remarks, and one button that carries the choice out. */
export function DecisionForm({
  choice,
  onChoiceChange,
  releaseBlockedWords,
  partialBlockedWords,
  units,
  onRejectToggle,
  ...decisionProps
}: DecisionFormProps) {
  const t = useMessages();
  const decision = useDecision(decisionProps);
  const facts = outcomeFacts(decisionProps.row, units, decisionProps.rejectedStockKeys.length);

  if (decision.decidedChoice !== null) {
    return <p role="status">{t(decidedWords[decision.decidedChoice])}</p>;
  }
  const isRejecting = choice === 'reject';
  const needsReason = isReasonNeeded(choice, decisionProps.rejectedStockKeys.length);
  const submitBlockedWords = submitBlockedWordsOf(choice, releaseBlockedWords, partialBlockedWords);
  return (
    <SectionCard title={t('quality.disposition.card')}>
      <ChoiceTiles
        aria-label={t('quality.disposition.card')}
        items={choiceItems({
          t,
          ...facts,
          releaseBlockedWords,
          partialBlockedWords,
          isLocked: decision.isLocked,
        })}
        size="rows"
        value={choice}
        onChange={(next) => {
          // A choice changed while a decision is on its way would label a result it did not send.
          if (decision.isBusy || !isDecidable(next)) return;
          decision.clearErrors();
          onChoiceChange(next);
        }}
      />
      {choice === 'partial' ? (
        <UnitActionsTable
          units={units}
          rejected={decisionProps.rejectedStockKeys}
          disabled={decision.isLocked}
          onToggle={onRejectToggle}
        />
      ) : null}
      <RemarksField decision={decision} isRejecting={isRejecting} needsReason={needsReason} />
      {decision.failure ? <InlineAlert tone="error" title={decision.failure} /> : null}
      <div className="lq-sticky-actions">
        <SubmitButton
          choice={choice}
          blockedWords={submitBlockedWords}
          isBusy={decision.isBusy}
          onSubmit={() => {
            if (choice !== null) void decision.submit(choice);
          }}
        />
      </div>
    </SectionCard>
  );
}
