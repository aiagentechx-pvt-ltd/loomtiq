import { useEffect, useState } from 'react';
import { rejectReceiptSchema, type RejectReceiptInput, type WorklistRow } from '@loomtiq/contracts';
import {
  ConfirmDialog,
  InlineAlert,
  Select,
  useHeldCommand,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { isDecisionNeeded } from './decision-header-facts';
import {
  dispositionReasonOption,
  reasonChoiceOf,
  type DispositionReasonCode,
} from './disposition-reason-options';
import { receiptRefusalWords } from './receipt-refusal-words';
import { receiptKey, sharesReceipt } from './receipt-ref-key';
import type { QualityDecisionApi } from './quality-read-api';

export interface RejectReceiptDialogProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  onClose: () => void;
  onRejected: () => void;
}

type PeerLoad =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; peers: readonly WorklistRow[] };

/** The requests of this receipt that still need a disposition. */
function useReceiptPeers(api: QualityDecisionApi, row: WorklistRow): PeerLoad {
  const [load, setLoad] = useState<PeerLoad>({ kind: 'loading' });
  const receiptKeyText = row.receipt === undefined ? '' : receiptKey(row.receipt);

  useEffect(() => {
    let isCurrent = true;
    if (row.receipt === undefined) {
      setLoad({ kind: 'ready', peers: [] });
      return () => {
        isCurrent = false;
      };
    }
    void api.worklist({ pageSize: 100 }).then(
      (page) => {
        if (!isCurrent) return;
        const peers = page.rows.filter(
          (candidate) => sharesReceipt(row, candidate) && isDecisionNeeded(candidate.state),
        );
        setLoad({ kind: 'ready', peers });
      },
      () => {
        if (isCurrent) setLoad({ kind: 'failed' });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [api, row, receiptKeyText]);
  return load;
}

/** One command rejects every undecided request of the receipt. */
function useRejectReceipt({ api, row, onRejected }: RejectReceiptDialogProps) {
  const t = useMessages();
  const [reasonCode, setReasonCode] = useState<DispositionReasonCode | ''>('quality_reject');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<RejectReceiptInput>();

  function draftCommand(): RejectReceiptInput | undefined {
    if (row.receipt === undefined) {
      return undefined;
    }
    return rejectReceiptSchema.safeParse({
      commandId: intent.commandIdFor(`receipt-reject:${row.receipt.id}:${reasonCode}`),
      receipt: row.receipt,
      reasonCode,
      note: null,
    }).data;
  }

  async function confirm() {
    const command = held ?? draftCommand();
    if (command === undefined) {
      setFailure(t('quality.receipt.reject.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.rejectReceipt(sent));
      if (!outcome.ok) {
        setFailure(receiptRefusalWords(outcome.failure, t));
        return;
      }
      intent.finish();
      onRejected();
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    reasonCode,
    setReasonCode,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
    rejectReasons: [dispositionReasonOption(t, 'quality_reject')],
  };
}

/** Lists the undecided requests, then rejects the whole receipt. */
export function RejectReceiptDialog(props: RejectReceiptDialogProps) {
  const t = useMessages();
  const peers = useReceiptPeers(props.api, props.row);
  const reject = useRejectReceipt(props);
  const list =
    peers.kind === 'ready'
      ? peers.peers.map((peer) => peer.number).join(', ')
      : t('quality.receipt.reject.loading');
  return (
    <ConfirmDialog
      open
      danger
      titleKey="quality.receipt.reject.title"
      body={t('quality.receipt.reject.body', { requests: list })}
      confirmKey="quality.receipt.reject.confirm"
      confirmDisabled={reject.reasonCode === '' || peers.kind !== 'ready'}
      busy={reject.isBusy}
      onConfirm={() => void reject.confirm()}
      onCancel={props.onClose}
    >
      {peers.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('quality.receipt.reject.error.peers')} />
      ) : null}
      {reject.failure === null ? null : <InlineAlert tone="error" title={reject.failure} />}
      <Select
        aria-label={t('quality.receipt.reject.reason')}
        value={reject.reasonCode}
        disabled={reject.isLocked}
        options={[
          { value: '', label: t('quality.receipt.reject.reason.choose') },
          ...reject.rejectReasons,
        ]}
        onChange={(value) => reject.setReasonCode(reasonChoiceOf(value))}
      />
    </ConfirmDialog>
  );
}
