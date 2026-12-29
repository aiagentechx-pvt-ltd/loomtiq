import type { InspectionUnitView, WorklistRow } from '@loomtiq/contracts';
import {
  Button,
  ChoiceTiles,
  DisabledReason,
  InlineAlert,
  quantityText,
  SectionCard,
  TextField,
  type ChoiceTileItem,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import {
  dispositionOptions,
  isDecidable,
  optionOutcome,
  type OutcomeFacts,
  type DecidableChoice,
  type DispositionChoice,
} from './disposition-options';
import { inspectMoreBlockWords } from './inspect-more';
import { InspectMoreField } from './inspect-more-field';
import { UnitActionsTable } from './unit-actions-table';
import { useDecision, type DecisionInput } from './use-decision';

export interface DecisionFormProps extends DecisionInput {
  /** What the inspector chose; null until they choose, when the one the result allows is not picked for them. */
  choice: DecidableChoice | null;
  onChoiceChange: (choice: DecidableChoice) => void;
  /** Why Release is turned off, or null when it may be sent. The server still has the last word. */
  releaseBlockedWords: string | null;
  /** Why Partial release is turned off, or null when it may be chosen. */
  partialBlockedWords: string | null;
  units: readonly InspectionUnitView[];
  onRejectToggle: (stockKeyId: string, isRejected: boolean) => void;
  /** Opens the request that a decision to inspect more made. */
  onFollowUp?: ((requestId: string) => void) | undefined;
}

const submitWords = {
  release: 'quality.disposition.release',
  partial: 'quality.disposition.confirmPartial',
  hold: 'quality.disposition.inspectMore.confirm',
  reject: 'quality.disposition.confirmReject',
} as const satisfies Record<DecidableChoice, MessageKey>;

const decidedWords = {
  release: 'quality.disposition.released',
  partial: 'quality.disposition.partiallyReleased',
  hold: 'quality.disposition.inspectMore.done',
  reject: 'quality.disposition.rejected',
} as const satisfies Record<DecidableChoice, MessageKey>;

interface SubmitButtonProps {
  choice: DecidableChoice | null;
  /** Why the button is turned off, or null. */
  blockedWords: string | null;
  decision: Pick<Decision, 'isBusy' | 'submit'>;
}

/** The one primary button: Release or Confirm reject, turned off with its reason when the result forbids it. */
function SubmitButton({ choice, blockedWords, decision }: SubmitButtonProps) {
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
    <Button primary onClick={() => void decision.submit(choice)} disabled={decision.isBusy}>
      {t(submitWords[choice])}
    </Button>
  );
}

/** Why each choice is turned off, or null. */
type BlockedWords = Readonly<Record<Exclude<DecidableChoice, 'reject'>, string | null>>;

function blockedWordsOf(choice: DispositionChoice | null, blocked: BlockedWords): string | null {
  return choice === null || choice === 'reject' || choice === 'concession' ? null : blocked[choice];
}

interface ChoiceItemsInput extends OutcomeFacts {
  t: ReturnType<typeof useMessages>;
  blocked: BlockedWords;
  isLocked: boolean;
}

/** The five rows. A blocked choice says why beside what it would do. */
function choiceItems(input: ChoiceItemsInput) {
  return dispositionOptions.map((option): ChoiceTileItem<DispositionChoice> => {
    const words = blockedWordsOf(option.choice, input.blocked);
    // A blocked Release can still be looked at; the other blocked choices cannot be chosen.
    const isBlocked = option.choice !== 'release' && words !== null;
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

type Decision = ReturnType<typeof useDecision>;

interface RemarksFieldProps {
  decision: Pick<Decision, 'remarks' | 'setRemarks' | 'notice' | 'isLocked'>;
  isRejecting: boolean;
  needsReason: boolean;
}

function RemarksField({ decision, isRejecting, needsReason }: RemarksFieldProps) {
  const { remarksError } = decision.notice;
  return (
    <TextField
      name="remarks"
      labelKey={isRejecting ? 'quality.disposition.reason' : 'quality.disposition.remarks'}
      value={decision.remarks}
      disabled={decision.isLocked}
      onChange={decision.setRemarks}
      {...(remarksError === undefined ? {} : { error: remarksError })}
      multiline
      required={needsReason}
      optional={!needsReason}
    />
  );
}

interface DecidedNoteProps {
  decided: NonNullable<Decision['decided']>;
  onFollowUp: DecisionFormProps['onFollowUp'];
}

/** What was decided, and the way to the request that a decision to inspect more made. */
function DecidedNote({ decided, onFollowUp }: DecidedNoteProps) {
  const t = useMessages();
  const { choice, followUpRequestId } = decided;
  return (
    <div>
      <p role="status">{t(decidedWords[choice])}</p>
      {followUpRequestId === null || onFollowUp === undefined ? null : (
        <Button onClick={() => onFollowUp(followUpRequestId)}>
          {t('quality.disposition.inspectMore.open')}
        </Button>
      )}
    </div>
  );
}

type ChoiceDetailsProps = Pick<
  DecisionFormProps,
  'choice' | 'units' | 'rejectedStockKeys' | 'onRejectToggle' | 'inspectMore'
> & { decision: Decision };

/** What the chosen decision needs besides the remarks: the units to reject, or how many more to inspect. */
function ChoiceDetails({ choice, decision, ...details }: ChoiceDetailsProps) {
  if (choice === 'partial') {
    return (
      <UnitActionsTable
        units={details.units}
        rejected={details.rejectedStockKeys}
        disabled={decision.isLocked}
        onToggle={details.onRejectToggle}
      />
    );
  }
  return choice === 'hold' ? (
    <InspectMoreField
      inspectMore={details.inspectMore}
      error={decision.notice.furtherUnitsError}
      disabled={decision.isLocked}
    />
  ) : null;
}

interface ChoiceListProps extends Pick<DecisionFormProps, 'choice' | 'onChoiceChange'> {
  facts: OutcomeFacts;
  blocked: BlockedWords;
  decision: Decision;
}

function ChoiceList({ choice, onChoiceChange, facts, blocked, decision }: ChoiceListProps) {
  const t = useMessages();
  return (
    <ChoiceTiles
      aria-label={t('quality.disposition.card')}
      items={choiceItems({ t, ...facts, blocked, isLocked: decision.isLocked })}
      size="rows"
      value={choice}
      onChange={(next) => {
        // A choice changed while a decision is on its way would label a result it did not send.
        if (decision.isBusy || !isDecidable(next)) return;
        decision.notice.clearErrors();
        onChoiceChange(next);
      }}
    />
  );
}

/** The Disposition card: the choice, the remarks, and one button that carries the choice out. */
export function DecisionForm({
  choice,
  onChoiceChange,
  releaseBlockedWords,
  partialBlockedWords,
  units,
  onRejectToggle,
  onFollowUp,
  ...decisionProps
}: DecisionFormProps) {
  const t = useMessages();
  const decision = useDecision(decisionProps);
  const { row, rejectedStockKeys, inspectMore } = decisionProps;
  const { block } = inspectMore;
  const { failure, holdRefusal } = decision.notice;

  if (decision.decided !== null) {
    return <DecidedNote decided={decision.decided} onFollowUp={onFollowUp} />;
  }
  const blocked: BlockedWords = {
    release: releaseBlockedWords,
    partial: partialBlockedWords,
    hold: block === null ? holdRefusal : t(inspectMoreBlockWords[block]),
  };
  const facts = outcomeFacts(row, units, rejectedStockKeys.length);
  return (
    <SectionCard title={t('quality.disposition.card')}>
      <ChoiceList
        choice={choice}
        onChoiceChange={onChoiceChange}
        facts={facts}
        blocked={blocked}
        decision={decision}
      />
      <ChoiceDetails
        choice={choice}
        units={units}
        rejectedStockKeys={rejectedStockKeys}
        onRejectToggle={onRejectToggle}
        inspectMore={inspectMore}
        decision={decision}
      />
      <RemarksField
        decision={decision}
        isRejecting={choice === 'reject'}
        needsReason={isReasonNeeded(choice, rejectedStockKeys.length)}
      />
      {failure ? <InlineAlert tone="error" title={failure} /> : null}
      <div className="lq-sticky-actions">
        <SubmitButton
          choice={choice}
          blockedWords={blockedWordsOf(choice, blocked)}
          decision={decision}
        />
      </div>
    </SectionCard>
  );
}
