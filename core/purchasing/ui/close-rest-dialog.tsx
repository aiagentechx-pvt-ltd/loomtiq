import { useCallback, useEffect, useId, useState } from 'react';
import {
  closeRestDecisions,
  inventoryCommandLimits,
  type CloseExpectedReceiptRestResult,
  type ExpectedReceiptDetail,
  type RestClosureReasons,
} from '@loomtiq/contracts';
import {
  ErrorState,
  FormDialog,
  InlineAlert,
  LoadingState,
  LockedFields,
  quantityText,
  Stack,
  textOrDash,
  TextField,
  useLoaded,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { RestLine } from './close-rest-logic';
import { NamedSelect } from './named-select';
import type { PurchasingReceivingApi, PurchasingRestApi } from './purchasing-read-api';
import { decisionOptions } from './review-decision-row-views';
import { isNoteTooLong } from './receipt-note';
import { useCloseRest, type RestLineEntry } from './use-close-rest';

type RestReasons = RestClosureReasons['rows'];

interface RestLineFieldsProps {
  rest: RestLine;
  position: number;
  entry: RestLineEntry;
  reasons: RestReasons;
  onChange: (entry: RestLineEntry) => void;
}

/** One line of the rest: what is still expected, how it is settled, and why. The dialog starts on the first line. */
function RestLineFields(props: RestLineFieldsProps) {
  const t = useMessages();
  const titleId = useId();
  const decisionId = useId();
  const { rest, position, entry, onChange } = props;
  useEffect(() => {
    if (position === 1) document.getElementById(decisionId)?.focus();
  }, [position, decisionId]);
  const { line, stillExpected } = rest;
  return (
    <div role="group" aria-labelledby={titleId}>
      <Stack gap="small">
        <strong id={titleId}>
          {t('purchasing.closeRest.line', {
            position,
            code: line.item.code,
            name: line.item.name,
          })}
        </strong>
        <p>
          {t('purchasing.closeRest.quantities', {
            stillExpected: quantityText(stillExpected),
            declared: quantityText(line.quantity),
            order: textOrDash(line.purchaseOrder.number),
          })}
        </p>
        <NamedSelect
          labelKey="purchasing.closeRest.decision"
          id={decisionId}
          value={entry.decision}
          placeholder={t('purchasing.closeRest.chooseDecision')}
          options={decisionOptions(closeRestDecisions, t)}
          onChange={(decision) => onChange({ ...entry, decision })}
        />
        <NamedSelect
          labelKey="purchasing.closeRest.reason"
          value={entry.reasonCode}
          placeholder={t('purchasing.closeRest.chooseReason')}
          options={props.reasons.map(({ code, label }) => ({ value: code, label }))}
          onChange={(reasonCode) => onChange({ ...entry, reasonCode })}
        />
        <TextField
          name={`closeRestNote-${line.lineId}`}
          labelKey="purchasing.closeRest.note"
          value={entry.note}
          error={
            isNoteTooLong(entry.note)
              ? t('purchasing.review.noteTooLong', { max: inventoryCommandLimits.noteLength })
              : undefined
          }
          onChange={(note) => onChange({ ...entry, note })}
          optional
          multiline
        />
      </Stack>
    </div>
  );
}

interface CloseRestFormProps extends Omit<CloseRestDialogProps, 'expectedReceiptId' | 'reasons'> {
  reasons: RestReasons;
  expected: ExpectedReceiptDetail;
  onReload: () => void;
}

function CloseRestForm({ api, expected, reasons, ...handlers }: CloseRestFormProps) {
  const t = useMessages();
  const closing = useCloseRest({ api, expected, onClosed: handlers.onClosed });
  const { problem } = closing;
  // A closing on its way cannot be called back, so the dialog waits for its answer.
  const cancelUnlessBusy = () => {
    if (!closing.isBusy) handlers.onCancel();
  };
  return (
    <FormDialog
      open
      title={t('purchasing.closeRest.title', {
        number: expected.number ?? t('purchasing.row.unnumbered'),
      })}
      confirmLabel={t('purchasing.row.action.closeRest')}
      confirmDisabled={!closing.canClose || reasons.length === 0}
      busy={closing.isBusy}
      onConfirm={() => void closing.close()}
      onCancel={cancelUnlessBusy}
    >
      <Stack>
        {problem ? (
          <InlineAlert
            tone="error"
            title={problem.words}
            action={
              problem.canReload
                ? { label: t('purchasing.closeRest.reload'), onClick: handlers.onReload }
                : undefined
            }
          />
        ) : null}
        {reasons.length === 0 ? (
          <InlineAlert tone="warning" title={t('purchasing.closeRest.noReasons')} />
        ) : null}
        <p>
          {closing.lines.length === 0
            ? t('purchasing.error.nothing_still_expected')
            : t('purchasing.closeRest.intro')}
        </p>
        <LockedFields isLocked={closing.isLocked}>
          <Stack>
            {closing.lines.map((rest, index) => (
              <RestLineFields
                key={rest.line.lineId}
                rest={rest}
                position={index + 1}
                entry={closing.entryOf(rest.line.lineId)}
                reasons={reasons}
                onChange={(entry) => closing.setEntry(rest.line.lineId, entry)}
              />
            ))}
          </Stack>
        </LockedFields>
      </Stack>
    </FormDialog>
  );
}

export interface CloseRestDialogProps {
  api: PurchasingRestApi & Pick<PurchasingReceivingApi, 'expectedReceipt'>;
  expectedReceiptId: string;
  /** The edition's reasons for closing a rest, or null while the host reads them. Without one the rest cannot be closed. */
  reasons: RestReasons | null;
  onClosed: (status: CloseExpectedReceiptRestResult['status']) => void;
  onCancel: () => void;
}

/** Closes everything that is still expected on one expected receipt, with a decision and a reason per line. */
export function CloseRestDialog({ expectedReceiptId, reasons, ...props }: CloseRestDialogProps) {
  const t = useMessages();
  const { api, onCancel } = props;
  const [loadCount, setLoadCount] = useState(0);
  const load = useCallback(async () => {
    const expected = await api.expectedReceipt(expectedReceiptId);
    if (!expected) {
      throw new Error(`Expected receipt ${expectedReceiptId} was not found.`);
    }
    // The count comes back with the receipt: a higher one is a new reading, and the form starts over.
    return { expected, loadCount };
  }, [api, expectedReceiptId, loadCount]);
  const loaded = useLoaded(load);
  const reload = () => setLoadCount((count) => count + 1);
  if (loaded.kind === 'ready' && reasons !== null) {
    return (
      <CloseRestForm
        key={loaded.value.loadCount}
        {...props}
        reasons={reasons}
        expected={loaded.value.expected}
        onReload={reload}
      />
    );
  }
  return (
    <FormDialog open title={t('purchasing.row.action.closeRest')} onCancel={onCancel}>
      {loaded.kind === 'failed' ? (
        <ErrorState titleKey="purchasing.closeRest.loadFailed" onRetry={reload} />
      ) : (
        <LoadingState />
      )}
    </FormDialog>
  );
}
