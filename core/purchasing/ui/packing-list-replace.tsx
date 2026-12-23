import { useRef, useState } from 'react';
import {
  purchasingCommandErrors,
  type ExpectedReceiptDetail,
  type PackingListPreview,
  type VoidExpectedReceiptInput,
} from '@loomtiq/contracts';
import { ConfirmDialog, formatPlainDate, InlineAlert, Stack, TextField } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { CommandNotJudgedError, WriteErrorCode } from '@loomtiq/write/envelope';
import { refusalText } from './purchasing-error-messages';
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
  commandIdFor: (key: string) => string;
  onClose: () => void;
  afterClose: () => void;
}

type VoidOutcome =
  | { kind: 'voided' }
  | { kind: 'refused'; reason: string }
  /** Only a new preview can say how the receipt stands now. */
  | { kind: 'unsettled'; noticeKey: MessageKey };

async function sendVoid(
  api: ReplaceReceiptApi,
  command: VoidExpectedReceiptInput,
  t: ReturnType<typeof useMessages>,
): Promise<VoidOutcome> {
  try {
    const answer = await api.voidExpectedReceipt(command);
    if (answer.ok) return { kind: 'voided' };
    switch (answer.failure.code) {
      case purchasingCommandErrors.expectedReceiptVoided.code:
        return {
          kind: 'unsettled',
          noticeKey: 'purchasing.packingListReplace.voidedElsewhere',
        };
      case WriteErrorCode.conflict:
        return {
          kind: 'unsettled',
          noticeKey: 'purchasing.packingListReplace.changedElsewhere',
        };
      default:
        return { kind: 'refused', reason: refusalText(answer.failure, t) };
    }
  } catch (error) {
    // Turned away, such as without the right: a new preview would not tell why.
    return error instanceof CommandNotJudgedError && error.outcome === 'notJudged'
      ? { kind: 'refused', reason: error.message }
      : { kind: 'unsettled', noticeKey: 'purchasing.packingListReplace.voidUnknown' };
  }
}

/** A void leaves the gate visit and the gate pass on the old receipt, so the person is told first. */
function GateWarnings({
  receipt,
  receiptName,
}: {
  receipt: ExpectedReceiptDetail;
  receiptName: string;
}) {
  const t = useMessages();
  return (
    <>
      {receipt.vehicleOnSite ? (
        <InlineAlert
          tone="warning"
          title={t('purchasing.packingListReplace.vehicleOnSite', { receipt: receiptName })}
        />
      ) : null}
      {receipt.gatePassIssued ? (
        <InlineAlert
          tone="warning"
          title={t('purchasing.packingListReplace.gatePassIssued', { receipt: receiptName })}
        />
      ) : null}
    </>
  );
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
    const outcome = await sendVoid(props.api, { commandId, ...body }, t);
    setBusy(false);
    if (outcome.kind === 'refused') {
      setFailure(outcome.reason);
      return;
    }
    props.onClose();
    await (outcome.kind === 'voided'
      ? props.onVoided(receiptName)
      : props.onNotVoided(t(outcome.noticeKey, { receipt: receiptName })));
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
      <Stack gap="small">
        <GateWarnings receipt={receipt} receiptName={receiptName} />
        <TextField
          name="replaceReason"
          labelKey="purchasing.packingListReplace.reason"
          value={reason}
          onChange={setReason}
          required
        />
        {failure === null ? null : <InlineAlert tone="error" title={failure} />}
      </Stack>
    </ConfirmDialog>
  );
}

interface PackingListReplaceProps extends ReplaceOutcomes {
  liveReceipt: LiveReceipt;
  /** Absent when the person may not replace, or the preview is not ready to import. */
  api: ReplaceReceiptApi | undefined;
  /** One id per receipt, version and reason, so that a press after a lost answer repeats the void. */
  voidCommandIdFor: (key: string) => string;
}

/**
 * Says which live receipt already carries the document, and offers to replace it. Key it by the
 * receipt, so that a slow read of one receipt never opens over the notice of another.
 */
export function PackingListReplace({
  liveReceipt,
  api,
  voidCommandIdFor,
  onVoided,
  onNotVoided,
}: PackingListReplaceProps) {
  const t = useMessages();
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
          commandIdFor={voidCommandIdFor}
          onVoided={onVoided}
          onNotVoided={onNotVoided}
          onClose={() => setOpen(false)}
          afterClose={() => setReceipt(null)}
        />
      ) : null}
    </>
  );
}
