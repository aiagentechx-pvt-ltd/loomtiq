import { useEffect, useState } from 'react';
import {
  rejectReceiptSchema,
  type ReceiptRef,
  type RejectReceiptInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import {
  ConfirmDialog,
  InlineAlert,
  Select,
  useHeldCommand,
  useIntentCommandId,
  type WhereUsedItem,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { isDecisionNeeded } from './decision-header-facts';
import {
  dispositionReasonOption,
  reasonChoiceOf,
  type DispositionReasonCode,
} from './disposition-reason-options';
import { receiptRefusalWords } from './receipt-refusal-words';
import type { QualityDecisionApi } from './quality-read-api';

export interface RejectReceiptDialogProps {
  api: QualityDecisionApi;
  receipt: ReceiptRef;
  onClose: () => void;
  onRejected: () => void;
}

type PeerLoad =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; willReject: readonly WorklistRow[]; blockers: readonly WorklistRow[] };

const RECEIPT_PAGE_SIZE = 50;

/** Every request of this receipt, following the worklist until there is no next page. */
async function loadReceiptRequests(
  api: QualityDecisionApi,
  receipt: ReceiptRef,
  isCurrent: () => boolean,
): Promise<WorklistRow[]> {
  const rows: WorklistRow[] = [];
  const seenTokens = new Set<string>();
  let pageToken: string | undefined;
  do {
    const page = await api.worklist({
      receiptModule: receipt.module,
      receiptType: receipt.type,
      receiptId: receipt.id,
      pageSize: RECEIPT_PAGE_SIZE,
      ...(pageToken === undefined ? {} : { pageToken }),
    });
    if (!isCurrent()) return rows;
    rows.push(...page.rows);
    pageToken = page.nextPageToken ?? undefined;
    // A token that comes back would loop for ever.
    if (pageToken !== undefined && seenTokens.has(pageToken)) return rows;
    if (pageToken !== undefined) seenTokens.add(pageToken);
  } while (pageToken !== undefined);
  return rows;
}

function hasNoDisposition(row: WorklistRow): boolean {
  return row.state !== 'decided' && row.state !== 'cancelled';
}

/** The requests of this receipt that still need a disposition. */
function useReceiptPeers(api: QualityDecisionApi, receipt: ReceiptRef): PeerLoad {
  const [load, setLoad] = useState<PeerLoad>({ kind: 'loading' });
  const receiptModule = receipt.module;
  const receiptType = receipt.type;
  const receiptId = receipt.id;

  useEffect(() => {
    let isCurrent = true;
    void loadReceiptRequests(
      api,
      { module: receiptModule, type: receiptType, id: receiptId },
      () => isCurrent,
    ).then(
      (rows) => {
        if (!isCurrent) return;
        const open = rows.filter(hasNoDisposition);
        setLoad({
          kind: 'ready',
          willReject: open.filter((row) => isDecisionNeeded(row.state)),
          blockers: open.filter((row) => !isDecisionNeeded(row.state)),
        });
      },
      () => {
        if (isCurrent) setLoad({ kind: 'failed' });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [api, receiptModule, receiptType, receiptId]);
  return load;
}

/** One command rejects every undecided request of the receipt. */
function useRejectReceipt({ api, receipt, onRejected }: RejectReceiptDialogProps) {
  const t = useMessages();
  const [reasonCode, setReasonCode] = useState<DispositionReasonCode | ''>('quality_reject');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<RejectReceiptInput>();

  function draftCommand(): RejectReceiptInput | undefined {
    return rejectReceiptSchema.safeParse({
      commandId: intent.commandIdFor(`receipt-reject:${receipt.id}:${reasonCode}`),
      receipt,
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

function peerItems(
  peers: Extract<PeerLoad, { kind: 'ready' }>,
  t: ReturnType<typeof useMessages>,
): WhereUsedItem[] {
  return [
    ...peers.willReject.map((row) => ({
      key: row.requestId,
      label: t('quality.receipt.reject.willReject', { number: row.number }),
    })),
    ...peers.blockers.map((row) => ({
      key: row.requestId,
      label: t('quality.receipt.reject.needsDecision', { number: row.number }),
    })),
  ];
}

/** The sentence above the list: what happens, what must happen first, or why there is nothing to do. */
function rejectBodyKey(peers: Extract<PeerLoad, { kind: 'ready' }>): MessageKey {
  if (peers.blockers.length > 0) return 'quality.receipt.reject.body.blocked';
  return peers.willReject.length > 0
    ? 'quality.receipt.reject.body'
    : 'quality.receipt.reject.body.nothing';
}

/** Lists the undecided requests, then rejects the whole receipt. */
export function RejectReceiptDialog(props: RejectReceiptDialogProps) {
  const t = useMessages();
  const peers = useReceiptPeers(props.api, props.receipt);
  const reject = useRejectReceipt(props);
  const canConfirm =
    peers.kind === 'ready' &&
    peers.willReject.length > 0 &&
    peers.blockers.length === 0 &&
    reject.reasonCode !== '';
  return (
    <ConfirmDialog
      open
      danger
      titleKey="quality.receipt.reject.title"
      body={peers.kind === 'ready' ? t(rejectBodyKey(peers)) : t('quality.receipt.reject.loading')}
      whereUsed={peers.kind === 'ready' ? peerItems(peers, t) : []}
      confirmKey="quality.receipt.reject.confirm"
      confirmDisabled={!canConfirm}
      busy={reject.isBusy}
      onConfirm={() => void reject.confirm()}
      onCancel={props.onClose}
    >
      {peers.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('quality.receipt.reject.error.peers')} />
      ) : null}
      {reject.failure === null ? null : <InlineAlert tone="error" title={reject.failure} />}
      <div className="lq-field">
        <label className="lq-field-label" htmlFor="receipt-reject-reason">
          {t('quality.receipt.reject.reason')}
        </label>
        <Select
          id="receipt-reject-reason"
          aria-label={t('quality.receipt.reject.reason')}
          value={reject.reasonCode}
          disabled={reject.isLocked}
          options={[
            { value: '', label: t('quality.receipt.reject.reason.choose') },
            ...reject.rejectReasons,
          ]}
          onChange={(value) => reject.setReasonCode(reasonChoiceOf(value))}
        />
      </div>
    </ConfirmDialog>
  );
}
