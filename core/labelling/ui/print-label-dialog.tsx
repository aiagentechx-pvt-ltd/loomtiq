import { useState } from 'react';
import {
  labellingErrors,
  labellingLimits,
  printLabelsCommandSchema,
  reprintLabelsCommandSchema,
  type Printer,
  type PrintLabelsCommand,
  type PrintResult,
  type ReprintLabelsCommand,
} from '@loomtiq/contracts';
import {
  FormDialog,
  InlineAlert,
  LoadingState,
  LookupSelect,
  NumberField,
  useHeldCommand,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import type { LabellingApi } from './labelling-api';
import { usePrinters } from './use-printers';

/** One reason a reprint may give, with the words to show: the pack's code and its translated label. */
export interface ReprintReasonOption {
  code: string;
  label: string;
}

/** What to print: the kind of label and the units, packages, places or codes it is for. */
export interface LabelSubjectsToPrint {
  kind: PrintLabelsCommand['kind'];
  subjects: PrintLabelsCommand['subjects'];
}

export interface PrintLabelDialogProps {
  api: Pick<LabellingApi, 'listPrinters' | 'print' | 'reprint'>;
  labels: LabelSubjectsToPrint;
  /** The subjects were printed before: the dialog reprints, and asks for a reason from `reasons`. */
  printedBefore?: boolean;
  reasons?: readonly ReprintReasonOption[];
  onClose: () => void;
  /** Runs when the printer took the labels, before the dialog closes. */
  onPrinted?: (result: PrintResult) => void;
}

const WORDS_BY_OUTCOME: Record<'failed' | 'unknown', MessageKey> = {
  failed: 'labelling.print.error.failed',
  unknown: 'labelling.print.error.unconfirmed',
};

function usePrint(props: PrintLabelDialogProps) {
  const { api, labels, printedBefore = false, onPrinted } = props;
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<
    PrintLabelsCommand | ReprintLabelsCommand
  >();
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function print(choice: { printerId: string; copies: number; reasonCode: string }) {
    const body = {
      commandId: ids.commandIdFor(JSON.stringify(choice)),
      printerId: choice.printerId,
      kind: labels.kind,
      copies: choice.copies,
      subjects: labels.subjects,
    };
    const parsed = printedBefore
      ? reprintLabelsCommandSchema.safeParse({ ...body, reasonCode: choice.reasonCode })
      : printLabelsCommandSchema.safeParse(body);
    if (held === null && !parsed.success) {
      setFailure(t('labelling.print.error.invalid'));
      return;
    }
    const command = held ?? parsed.data;
    if (command === undefined) {
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) =>
        'reasonCode' in sent ? api.reprint(sent) : api.print(sent),
      );
      ids.finish();
      if (!outcome.ok) {
        setFailure(
          outcome.failure.code === labellingErrors.printerUnreachable.code
            ? t('labelling.print.error.printerUnreachable')
            : refusalSentence(outcome.failure),
        );
        return;
      }
      if (outcome.result.outcome !== 'sent') {
        setFailure(t(WORDS_BY_OUTCOME[outcome.result.outcome]));
        return;
      }
      onPrinted?.(outcome.result);
    } catch (error) {
      setFailure(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return { print, isBusy, isLocked: isBusy || held !== null, failure };
}

interface PrintFieldsProps {
  printers: readonly Printer[];
  printerId: string;
  copies: number | null;
  /** Without reasons the dialog is a first print and shows no reason field. */
  reasons: readonly ReprintReasonOption[] | null;
  reasonCode: string;
  isLocked: boolean;
  onPrinter: (printerId: string) => void;
  onCopies: (copies: number | null) => void;
  onReason: (reasonCode: string) => void;
}

function PrintFields(props: PrintFieldsProps) {
  const { printers, printerId, copies, reasons, reasonCode, isLocked } = props;
  const t = useMessages();
  return (
    <>
      <LookupSelect
        name="printerId"
        labelKey="labelling.print.printer"
        placeholder={t('labelling.print.printer.placeholder')}
        required
        value={printerId}
        disabled={isLocked}
        options={printers.map((printer) => ({ value: printer.id, label: printer.name }))}
        onChange={props.onPrinter}
      />
      <NumberField
        name="copies"
        labelKey="labelling.print.copies"
        hint={t('labelling.print.copies.hint', { max: labellingLimits.copiesMax })}
        required
        min={1}
        max={labellingLimits.copiesMax}
        value={copies}
        onChange={props.onCopies}
      />
      {reasons === null ? null : (
        <LookupSelect
          name="reasonCode"
          labelKey="labelling.print.reason"
          placeholder={t('labelling.print.reason.placeholder')}
          required
          value={reasonCode}
          disabled={isLocked}
          options={reasons.map((reason) => ({ value: reason.code, label: reason.label }))}
          onChange={props.onReason}
        />
      )}
    </>
  );
}

/** What the printers read says: loading, failed with a retry, none switched on, or nothing to say. */
function PrintersNotice({ read }: { read: ReturnType<typeof usePrinters> }) {
  const t = useMessages();
  if (read.state.kind === 'loading') {
    return <LoadingState />;
  }
  if (read.state.kind === 'failed') {
    return (
      <InlineAlert
        tone="error"
        title={t('labelling.print.error.load')}
        action={{ label: t('list.error.retry'), onClick: read.read }}
      />
    );
  }
  return read.state.printers.some((printer) => printer.active) ? null : (
    <InlineAlert tone="warning" title={t('labelling.print.noPrinters')} />
  );
}

/**
 * Mount it to print or reprint labels; unmount it to close. It asks for the printer and the
 * copies, and for a reason when the subjects were printed before. A refusal, such as an
 * unreachable printer, stays in the dialog and keeps what was chosen.
 */
export function PrintLabelDialog(props: PrintLabelDialogProps) {
  const { printedBefore = false, reasons = [], onClose } = props;
  const t = useMessages();
  const read = usePrinters(props.api);
  const request = usePrint(props);
  const [chosenPrinterId, setChosenPrinterId] = useState('');
  const [copies, setCopies] = useState<number | null>(1);
  const [reasonCode, setReasonCode] = useState('');
  const active = read.state.kind === 'ready' ? read.state.printers.filter((p) => p.active) : [];
  const onlyPrinterId = active.length === 1 ? (active[0]?.id ?? '') : '';
  const printerId = chosenPrinterId === '' ? onlyPrinterId : chosenPrinterId;
  const isReady = printerId !== '' && copies !== null && (!printedBefore || reasonCode !== '');

  return (
    <FormDialog
      open
      title={t(printedBefore ? 'labelling.reprint.title' : 'labelling.print.title')}
      confirmLabel={t(printedBefore ? 'labelling.reprint.confirm' : 'labelling.print.confirm')}
      confirmDisabled={!isReady || request.isLocked}
      busy={request.isBusy}
      onConfirm={() => {
        if (isReady) {
          void request.print({ printerId, copies, reasonCode });
        }
      }}
      onCancel={onClose}
    >
      {request.failure === null ? null : <InlineAlert tone="error" title={request.failure} />}
      {printedBefore ? (
        <InlineAlert tone="info" title={t('labelling.print.reprintNotice')} />
      ) : null}
      <PrintersNotice read={read} />
      {active.length === 0 ? null : (
        <PrintFields
          printers={active}
          printerId={printerId}
          copies={copies}
          reasons={printedBefore ? reasons : null}
          reasonCode={reasonCode}
          isLocked={request.isLocked}
          onPrinter={setChosenPrinterId}
          onCopies={setCopies}
          onReason={setReasonCode}
        />
      )}
    </FormDialog>
  );
}
