import { useRef, useState } from 'react';
import {
  purchasingCommandErrors,
  type ExpectedReceiptDetail,
  type PackingListPreview,
} from '@loomtiq/contracts';
import {
  ConfirmDialog,
  formatPlainDate,
  InlineAlert,
  TextField,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import { commandRefusalText } from './purchasing-error-messages';
import type { PurchasingEntryApi, PurchasingReceivingApi } from './purchasing-read-api';

/** What replacing needs beyond the import. Give it only to a person who may void and submit. */
export type ReplaceReceiptApi = Pick<PurchasingReceivingApi, 'expectedReceipt'> &
  Pick<PurchasingEntryApi, 'voidExpectedReceipt'>;

type LiveReceipt = NonNullable<PackingListPreview['liveReceipt']>;

interface ReplaceOutcomes {
  /** The receipt is out of use: the file can be imported in its place. */
  onVoided: (receiptName: string) => Promise<void>;
  /** Someone else changed the receipt, or the answer was lost: `notice` says which. */
  onNotVoided: (notice: string) => Promise<void>;
}

interface ReplaceDialogProps extends ReplaceOutcomes {
  api: ReplaceReceiptApi;
  receipt: ExpectedReceiptDetail;
  open: boolean;
  /** One id per receipt, version and reason, so that a press after a lost answer repeats the void. */
  commandIdFor: (key: string) => string;
  onClose: () => void;
  afterClose: () => void;
}

type VoidOutcome = Awaited<ReturnType<ReplaceReceiptApi['voidExpectedReceipt']>>;

/** The notice for a void that a new preview must settle, or null when the outcome is clear. */
function unsettledNoticeKey(outcome: VoidOutcome | null): MessageKey | null {
  if (outcome === null) return 'purchasing.packingListReplace.voidUnknown';
  if (outcome.ok) return null;
  switch (outcome.failure.code) {
    case purchasingCommandErrors.expectedReceiptVoided.code:
      return 'purchasing.packingListReplace.voidedElsewhere';
    case WriteErrorCode.conflict:
      return 'purchasing.packingListReplace.changedElsewhere';
    default:
      return null;
  }
}

function ReplaceDialog(props: ReplaceDialogProps) {
  const t = useMessages();
  const { receipt } = props;
  const receiptName = receipt.number ?? t('purchasing.packingListReplace.draft');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function voidReceipt() {
    setBusy(true);
    setFailure(null);
    const body = { expectedReceiptId: receipt.id, expectedVersion: receipt.version, reason };
    const commandId = props.commandIdFor(JSON.stringify(body));
    const outcome = await props.api.voidExpectedReceipt({ commandId, ...body }).catch(() => null);
    setBusy(false);
    const noticeKey = unsettledNoticeKey(outcome);
    if (noticeKey !== null) {
      props.onClose();
      await props.onNotVoided(t(noticeKey, { receipt: receiptName }));
    } else if (outcome?.ok) {
      props.onClose();
      await props.onVoided(receiptName);
    } else if (outcome) {
      setFailure(commandRefusalText(outcome.failure, t));
    }
  }

  return (
    <ConfirmDialog
      open={props.open}
      danger
      titleKey="purchasing.packingListReplace.title"
      titleVars={{ receipt: receiptName }}
      body={t('purchasing.packingListReplace.body', {
        receipt: receiptName,
        date: formatPlainDate(receipt.expectedArrivalDate),
      })}
      confirmKey="purchasing.packingListReplace.confirm"
      confirmDisabled={reason.trim() === ''}
      busy={busy}
      onConfirm={() => void voidReceipt()}
      onCancel={() => {
        if (!busy) props.onClose();
      }}
      afterClose={props.afterClose}
    >
      <TextField
        name="replaceReason"
        labelKey="purchasing.packingListReplace.reason"
        value={reason}
        onChange={setReason}
        required
      />
      {failure === null ? null : <InlineAlert tone="error" title={failure} />}
    </ConfirmDialog>
  );
}

interface PackingListReplaceProps extends ReplaceOutcomes {
  liveReceipt: LiveReceipt;
  /** Absent when the person may not replace, or the preview is not ready to import. */
  api: ReplaceReceiptApi | undefined;
}

/**
 * Says which live receipt already carries the document, and offers to replace it. Key it by the
 * receipt, so that a slow read of one receipt never opens over the notice of another.
 */
export function PackingListReplace({
  liveReceipt,
  api,
  onVoided,
  onNotVoided,
}: PackingListReplaceProps) {
  const t = useMessages();
  const voidIntent = useIntentCommandId();
  const [receipt, setReceipt] = useState<ExpectedReceiptDetail | null>(null);
  const [open, setOpen] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const reading = useRef(false);

  async function openDialog(replaceApi: ReplaceReceiptApi) {
    if (reading.current) return;
    reading.current = true;
    const stored = await replaceApi.expectedReceipt(liveReceipt.id).catch(() => null);
    reading.current = false;
    setReceipt(stored);
    setOpen(stored !== null);
    setReadFailed(stored === null);
  }

  return (
    <>
      <InlineAlert
        tone="warning"
        title={t('purchasing.packingListReplace.alreadyOn', {
          receipt: liveReceipt.number ?? t('purchasing.packingListReplace.draft'),
        })}
        description={readFailed ? t('purchasing.packingListReplace.readFailed') : undefined}
        action={
          api && {
            label: t('purchasing.packingListReplace.open'),
            onClick: () => void openDialog(api),
          }
        }
      />
      {api && receipt ? (
        <ReplaceDialog
          api={api}
          receipt={receipt}
          open={open}
          commandIdFor={voidIntent.commandIdFor}
          onVoided={onVoided}
          onNotVoided={onNotVoided}
          onClose={() => setOpen(false)}
          afterClose={() => setReceipt(null)}
        />
      ) : null}
    </>
  );
}
