import { useState } from 'react';
import {
  purchasingCommandErrors,
  type ExpectedReceiptDetail,
  type PackingListPreview,
} from '@loomtiq/contracts';
import {
  ConfirmDialog,
  formatPlainDate,
  InlineAlert,
  newCommandId,
  TextField,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { purchasingErrorText } from './purchasing-error-messages';
import type { PurchasingEntryApi, PurchasingReceivingApi } from './purchasing-read-api';

/** What replacing needs beyond the import. Give it only to a person who may void and submit. */
export type ReplaceReceiptApi = Pick<PurchasingReceivingApi, 'expectedReceipt'> &
  Pick<PurchasingEntryApi, 'voidExpectedReceipt'>;

type LiveReceipt = NonNullable<PackingListPreview['liveReceipt']>;

interface ReplaceOutcomes {
  /** The receipt is out of use: the file can be imported in its place. */
  onVoided: (receiptName: string) => Promise<void>;
  /** The answer was lost, so only a new preview can tell whether the receipt is voided. */
  onVoidUnknown: (receiptName: string) => Promise<void>;
}

interface ReplaceDialogProps extends ReplaceOutcomes {
  api: ReplaceReceiptApi;
  receipt: ExpectedReceiptDetail;
  receiptName: string;
  onClose: () => void;
}

function ReplaceDialog(props: ReplaceDialogProps) {
  const t = useMessages();
  const { receipt, receiptName } = props;
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function voidReceipt() {
    setBusy(true);
    setFailure(null);
    // A new id each time is safe: a second void of the same receipt answers that it is voided.
    const outcome = await props.api
      .voidExpectedReceipt({
        commandId: newCommandId(),
        expectedReceiptId: receipt.id,
        expectedVersion: receipt.version,
        reason,
      })
      .catch(() => null);
    if (outcome === null) {
      props.onClose();
      await props.onVoidUnknown(receiptName);
      return;
    }
    if (outcome.ok || outcome.failure.code === purchasingCommandErrors.expectedReceiptVoided.code) {
      props.onClose();
      await props.onVoided(receiptName);
      return;
    }
    setFailure(purchasingErrorText(outcome.failure, t));
    setBusy(false);
  }

  return (
    <ConfirmDialog
      open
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

/** Says which live receipt already carries the document, and offers to replace it. */
export function PackingListReplace({
  liveReceipt,
  api,
  onVoided,
  onVoidUnknown,
}: PackingListReplaceProps) {
  const t = useMessages();
  const [receipt, setReceipt] = useState<ExpectedReceiptDetail | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const receiptName = liveReceipt.number ?? t('purchasing.packingListReplace.draft');
  const close = () => setReceipt(null);

  async function openDialog(replaceApi: ReplaceReceiptApi) {
    const stored = await replaceApi.expectedReceipt(liveReceipt.id).catch(() => null);
    setReceipt(stored);
    setReadFailed(stored === null);
  }

  return (
    <>
      <InlineAlert
        tone="warning"
        title={t('purchasing.packingListReplace.alreadyOn', { receipt: receiptName })}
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
          receiptName={receiptName}
          onVoided={onVoided}
          onVoidUnknown={onVoidUnknown}
          onClose={close}
        />
      ) : null}
    </>
  );
}
