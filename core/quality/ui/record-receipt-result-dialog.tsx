import { useState } from 'react';
import {
  receiptFailVerdict,
  recordReceiptResultSchema,
  type RecordReceiptResultInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import {
  ChoiceTiles,
  FormDialog,
  InlineAlert,
  Select,
  useHeldCommand,
  useIntentCommandId,
  type ChoiceTileItem,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  dispositionReasonOption,
  reasonChoiceOf,
  type DispositionReasonCode,
} from './disposition-reason-options';
import { receiptRefusalWords } from './receipt-refusal-words';
import type { QualityDecisionApi } from './quality-read-api';

export interface RecordReceiptResultDialogProps {
  api: QualityDecisionApi;
  row: WorklistRow;
  onClose: () => void;
  onRecorded: () => void;
}

type VerdictChoice = RecordReceiptResultInput['verdict'];

const verdictItems = (
  t: ReturnType<typeof useMessages>,
  isLocked: boolean,
): ChoiceTileItem<VerdictChoice>[] => [
  { key: 'pass', title: t('quality.receipt.record.verdict.pass'), disabled: isLocked },
  { key: 'fail', title: t('quality.receipt.record.verdict.fail'), disabled: isLocked },
];

/** Records one pass or fail for the whole receipt. */
function useRecordReceipt({ api, row, onRecorded }: RecordReceiptResultDialogProps) {
  const t = useMessages();
  const [verdict, setVerdict] = useState<VerdictChoice | null>(null);
  const [reasonCode, setReasonCode] = useState<DispositionReasonCode | ''>('');
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const intent = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<RecordReceiptResultInput>();

  function draftCommand(): RecordReceiptResultInput | undefined {
    if (row.receipt === undefined || verdict === null) {
      return undefined;
    }
    return recordReceiptResultSchema.safeParse({
      commandId: intent.commandIdFor(`receipt-result:${row.receipt.id}:${verdict}:${reasonCode}`),
      receipt: row.receipt,
      verdict,
      reasonCode: verdict === receiptFailVerdict ? reasonCode || null : null,
      note: null,
    }).data;
  }

  async function confirm() {
    const command = held ?? draftCommand();
    if (command === undefined) {
      setFailure(t('quality.receipt.record.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.recordReceiptResult(sent));
      if (!outcome.ok) {
        setFailure(receiptRefusalWords(outcome.failure, t));
        return;
      }
      intent.finish();
      onRecorded();
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    verdict,
    setVerdict,
    reasonCode,
    setReasonCode,
    failure,
    isBusy,
    isLocked: isBusy || held !== null,
    confirm,
    failReasons: [dispositionReasonOption(t, 'quality_fail')],
  };
}

/** Pass or fail for the receipt, with a reason when it fails. */
export function RecordReceiptResultDialog(props: RecordReceiptResultDialogProps) {
  const t = useMessages();
  const record = useRecordReceipt(props);
  const needsReason = record.verdict === receiptFailVerdict;
  const confirmDisabled = record.verdict === null || (needsReason && record.reasonCode === '');
  return (
    <FormDialog
      open
      title={t('quality.receipt.record.title')}
      confirmLabel={t('quality.receipt.record.confirm')}
      confirmDisabled={confirmDisabled}
      busy={record.isBusy}
      onConfirm={() => void record.confirm()}
      onCancel={props.onClose}
    >
      {record.failure === null ? null : <InlineAlert tone="error" title={record.failure} />}
      <ChoiceTiles
        aria-label={t('quality.receipt.record.verdict.label')}
        items={verdictItems(t, record.isLocked)}
        value={record.verdict}
        onChange={(next) => {
          if (record.isLocked) return;
          record.setVerdict(next);
          if (next === receiptFailVerdict && record.reasonCode === '') {
            record.setReasonCode('quality_fail');
          }
        }}
      />
      {needsReason ? (
        <div className="lq-field">
          <label className="lq-field-label" htmlFor="receipt-result-reason">
            {t('quality.receipt.record.reason')}
          </label>
          <Select
            id="receipt-result-reason"
            aria-label={t('quality.receipt.record.reason')}
            value={record.reasonCode}
            disabled={record.isLocked}
            options={[
              { value: '', label: t('quality.receipt.record.reason.choose') },
              ...record.failReasons,
            ]}
            onChange={(value) => record.setReasonCode(reasonChoiceOf(value))}
          />
        </div>
      ) : null}
    </FormDialog>
  );
}
