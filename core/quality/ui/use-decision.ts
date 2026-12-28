import { useState } from 'react';
import {
  decideDispositionSchema,
  inspectMoreAction,
  inspectMoreDecisionSchema,
  qualityDecisionErrors,
  type DispositionResult,
  type WorklistRow,
} from '@loomtiq/contracts';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import { actionOf, type DecidableChoice } from './disposition-options';
import { validFurtherUnits, type InspectMore } from './inspect-more';
import { decisionIntentKey, rejectActions } from './partial-release';
import type { DecisionCommand, DecisionFailure, QualityDecisionApi } from './quality-read-api';
import { cataloguedReceiptRefusalWords } from './receipt-refusal-words';

/** The remarks box: the contract names it `reason`. */
const REASON_FIELD = 'reason';
const FURTHER_UNITS_FIELD = 'furtherUnits';

/** The decision made here, and the request it made when it asked for more units. */
interface MadeDecision {
  choice: DecidableChoice;
  followUpRequestId: string | null;
}

/** What the last decision left to say: at the field that is wrong or at the choice, else above the button. */
function useDecisionNotice() {
  const t = useMessages();
  const [remarksError, setRemarksError] = useState<string | undefined>(undefined);
  const [furtherUnitsError, setFurtherUnitsError] = useState<string | undefined>(undefined);
  /** Why the person may not ask for more units: only the server knows who took part in the inspection. */
  const [holdRefusal, setHoldRefusal] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  /** Keeps `holdRefusal`: the person took part in this inspection, and no other try changes that. */
  function clearErrors() {
    setRemarksError(undefined);
    setFurtherUnitsError(undefined);
    setFailure(null);
  }

  function showRefusal(refusal: DecisionFailure) {
    const words = cataloguedReceiptRefusalWords(refusal, t) ?? refusalSentence(refusal);
    const field = refusal.fields?.[0]?.field;
    if (refusal.code === qualityDecisionErrors.secondPersonNeeded.code) {
      setHoldRefusal(words);
    } else if (field === REASON_FIELD) {
      setRemarksError(words);
    } else if (field === FURTHER_UNITS_FIELD) {
      setFurtherUnitsError(words);
    } else {
      setFailure(words);
    }
  }

  return {
    remarksError,
    setRemarksError,
    furtherUnitsError,
    setFurtherUnitsError,
    holdRefusal,
    failure,
    setFailure,
    clearErrors,
    showRefusal,
  };
}

interface DecisionDraftInput {
  commandId: string;
  row: WorklistRow;
  choice: DecidableChoice;
  remarks: string;
  rejectedStockKeys: readonly string[];
  furtherUnits: number | null;
}

/** The body for what the inspector chose, checked by its contract. */
function parsedDecision(draft: DecisionDraftInput) {
  const { commandId, row, choice, remarks, rejectedStockKeys, furtherUnits } = draft;
  const common = {
    commandId,
    requestId: row.requestId,
    expectedRequestVersion: row.version,
    reason: remarks.trim() === '' ? null : remarks,
  };
  if (choice === 'hold') {
    return inspectMoreDecisionSchema.safeParse({
      ...common,
      action: inspectMoreAction,
      furtherUnits,
    });
  }
  return decideDispositionSchema.safeParse({
    ...common,
    action: actionOf(choice),
    unitActions: choice === 'partial' ? rejectActions(rejectedStockKeys) : [],
  });
}

export interface DecisionInput {
  api: QualityDecisionApi;
  row: WorklistRow;
  /** The stock keys now rejected, failed units included. */
  rejectedStockKeys: readonly string[];
  inspectMore: InspectMore;
  onDecided: (result: DispositionResult) => void;
}

/** Sends one decision. The command is kept until the server judges it; a refusal frees its id. */
function useSentDecision({ api, onDecided }: Pick<DecisionInput, 'api' | 'onDecided'>) {
  const notice = useDecisionNotice();
  const [decided, setDecided] = useState<MadeDecision | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<DecisionCommand>();

  async function decide(command: DecisionCommand, choice: DecidableChoice) {
    notice.clearErrors();
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.decide(sent));
      intent.finish();
      if (outcome.ok) {
        setDecided({ choice, followUpRequestId: outcome.result.followUpRequestId });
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

  return { notice, decided, isBusy, intent, held, decide };
}

/** The remarks and the decision made from them, with what each field has to say after a send. */
export function useDecision({ row, rejectedStockKeys, inspectMore, ...port }: DecisionInput) {
  const t = useMessages();
  const [remarks, setRemarks] = useState('');
  const { notice, decided, isBusy, intent, held, decide } = useSentDecision(port);

  async function submit(choice: DecidableChoice) {
    if (held !== null) {
      await decide(held, choice);
      return;
    }
    notice.clearErrors();
    const furtherUnits = validFurtherUnits(inspectMore);
    if (choice === 'hold' && furtherUnits === null) {
      const maximum = inspectMore.unitsLeft;
      notice.setFurtherUnitsError(t('quality.disposition.inspectMore.invalid', { maximum }));
      return;
    }
    // A changed choice, a changed set of rejected units or a changed number is a new intent.
    const details = choice === 'hold' ? [String(furtherUnits)] : rejectedStockKeys;
    const commandId = intent.commandIdFor(decisionIntentKey(choice, details));
    const draft = { commandId, row, choice, remarks, rejectedStockKeys, furtherUnits };
    const command = parsedDecision(draft);
    if (!command.success) {
      notice.setRemarksError(command.error.issues[0]?.message);
      return;
    }
    await decide(command.data, choice);
  }

  const isLocked = isBusy || held !== null;
  return { remarks, setRemarks, notice, decided, isBusy, isLocked, submit };
}
