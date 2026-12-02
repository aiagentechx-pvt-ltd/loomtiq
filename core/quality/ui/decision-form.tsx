import { useRef, useState } from 'react';
import {
  decideDispositionSchema,
  dispositionMessages,
  type DispositionResult,
  type WorklistRow,
} from '@loomtiq/contracts';
import { Button, InlineAlert, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { newCommandId } from './command-id';
import type { QualityDecisionApi } from './quality-read-api';

export interface DecisionFormProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  onDecided: (result: DispositionResult) => void;
}

type Action = 'release' | 'reject';

/** Sends one decision. The command id is made once per intent and reused on a retry. */
function useDecision({ api, row, onDecided }: DecisionFormProps) {
  const t = useMessages();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [decidedAction, setDecidedAction] = useState<Action | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const commandId = useRef(newCommandId());

  async function submit(action: Action) {
    setFailure(null);
    const command = decideDispositionSchema.safeParse({
      commandId: commandId.current,
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      action,
      reason: action === 'reject' ? reason : null,
    });
    if (!command.success) {
      setReasonError(dispositionMessages.rejectNeedsReason);
      return;
    }
    setReasonError(undefined);
    setIsBusy(true);
    try {
      const outcome = await api.decide(command.data);
      if (outcome.ok) {
        setDecidedAction(action);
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

  return { reason, setReason, reasonError, failure, decidedAction, isBusy, submit };
}

/** Release (primary) and Reject. Reject asks for a reason first. */
export function DecisionForm(props: DecisionFormProps) {
  const t = useMessages();
  const [isRejecting, setIsRejecting] = useState(false);
  const decision = useDecision(props);
  const { isBusy } = decision;

  if (decision.decidedAction !== null) {
    return (
      <p role="status">
        {t(`quality.disposition.${decision.decidedAction === 'release' ? 'released' : 'rejected'}`)}
      </p>
    );
  }
  return (
    <div className="lq-sticky-actions">
      {decision.failure ? <InlineAlert tone="error" title={decision.failure} /> : null}
      {isRejecting ? (
        <>
          <TextField
            name="reason"
            labelKey="quality.disposition.reason"
            value={decision.reason}
            onChange={decision.setReason}
            {...(decision.reasonError === undefined ? {} : { error: decision.reasonError })}
            required
          />
          <Button kind="text" onClick={() => setIsRejecting(false)} disabled={isBusy}>
            {t('quality.disposition.cancel')}
          </Button>
          <Button primary onClick={() => void decision.submit('reject')} disabled={isBusy}>
            {t('quality.disposition.confirmReject')}
          </Button>
        </>
      ) : (
        <>
          <Button kind="text" onClick={() => setIsRejecting(true)} disabled={isBusy}>
            {t('quality.disposition.reject')}
          </Button>
          <Button primary onClick={() => void decision.submit('release')} disabled={isBusy}>
            {t('quality.disposition.release')}
          </Button>
        </>
      )}
    </div>
  );
}
