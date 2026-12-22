import { useId, useState, type FormEvent } from 'react';
import {
  printerResolutions,
  savePrinterCommandSchema,
  type Printer,
  type SavePrinterCommand,
} from '@loomtiq/contracts';
import {
  EntityDrawer,
  InlineAlert,
  LookupSelect,
  NumberField,
  SwitchField,
  TextField,
  useHeldCommand,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence, type WriteFailureBody } from '@loomtiq/write/envelope';
import type { LabellingApi } from './labelling-api';

const FIELDS = ['name', 'host', 'dpi', 'labelWidthMm', 'labelHeightMm'] as const;
type FieldName = (typeof FIELDS)[number];
type FieldErrors = Partial<Record<FieldName, string>>;

function isField(name: unknown): name is FieldName {
  return FIELDS.some((field) => field === name);
}

/** Puts each message on its field; what has no field becomes the summary. */
function placeMessages(messages: readonly { field: unknown; message: string }[]) {
  const errors: FieldErrors = {};
  const unplaced: string[] = [];
  for (const { field, message } of messages) {
    if (isField(field)) {
      errors[field] = message;
    } else {
      unplaced.push(message);
    }
  }
  return { errors, unplaced };
}

function refusalMessages(failure: WriteFailureBody) {
  const placed = placeMessages(failure.fields ?? []);
  const summary =
    placed.unplaced.length > 0 || failure.fields === undefined ? refusalSentence(failure) : null;
  return { errors: placed.errors, summary };
}

interface DraftValues {
  name: string;
  host: string;
  dpi: string;
  widthMm: number | null;
  heightMm: number | null;
  active: boolean;
}

function draftOf(printer: Printer | null): DraftValues {
  return {
    name: printer?.name ?? '',
    host: printer?.host ?? '',
    dpi: String(printer?.dpi ?? printerResolutions[0]),
    widthMm: printer?.widthMm ?? null,
    heightMm: printer?.heightMm ?? null,
    active: printer?.active ?? true,
  };
}

export interface PrinterFormDrawerProps {
  api: Pick<LabellingApi, 'savePrinter'>;
  /** The printer to change, or null to register a new one. */
  printer: Printer | null;
  onClose: () => void;
  onSaved: (printer: Printer) => void;
}

/** The command the draft makes, or the field messages the contract's checks give it. */
function commandOf(
  intent: { commandId: string; printer: Printer | null },
  draft: DraftValues,
): { command: SavePrinterCommand } | { errors: FieldErrors } {
  const parsed = savePrinterCommandSchema.safeParse({
    commandId: intent.commandId,
    printerId: intent.printer?.id ?? null,
    expectedVersion: intent.printer?.version ?? null,
    name: draft.name.trim(),
    host: draft.host.trim(),
    dpi: Number(draft.dpi),
    labelWidthMm: draft.widthMm,
    labelHeightMm: draft.heightMm,
    active: draft.active,
  });
  if (parsed.success) {
    return { command: parsed.data };
  }
  const issues = parsed.error.issues.map((issue) => ({
    field: issue.path[0],
    message: issue.message,
  }));
  return { errors: placeMessages(issues).errors };
}

function useSavePrinter({ api, printer, onSaved }: PrinterFormDrawerProps) {
  const t = useMessages();
  const intents = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<SavePrinterCommand>();
  const [isBusy, setIsBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [summary, setSummary] = useState<string | null>(null);

  async function save(draft: DraftValues) {
    const commandId = intents.commandIdFor(JSON.stringify([printer?.id, printer?.version, draft]));
    const made = held === null ? commandOf({ commandId, printer }, draft) : { command: held };
    if ('errors' in made) {
      setErrors(made.errors);
      setSummary(t('labelling.printers.error.invalid'));
      return;
    }
    setErrors({});
    setSummary(null);
    setIsBusy(true);
    try {
      const outcome = await send(made.command, (command) => api.savePrinter(command));
      if (!outcome.ok) {
        const shown = refusalMessages(outcome.failure);
        setErrors(shown.errors);
        setSummary(shown.summary);
        return;
      }
      intents.finish();
      onSaved(outcome.result);
    } catch (error) {
      setSummary(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return { save, isBusy, isLocked: isBusy || held !== null, errors, summary };
}

interface PrinterFieldsProps {
  draft: DraftValues;
  errors: FieldErrors;
  isLocked: boolean;
  onChange: (values: Partial<DraftValues>) => void;
}

function LabelSizeFields({ draft, errors, onChange }: Omit<PrinterFieldsProps, 'isLocked'>) {
  return (
    <>
      <NumberField
        name="labelWidthMm"
        labelKey="labelling.printers.form.width"
        required
        value={draft.widthMm}
        error={errors.labelWidthMm}
        onChange={(widthMm) => {
          onChange({ widthMm });
        }}
      />
      <NumberField
        name="labelHeightMm"
        labelKey="labelling.printers.form.height"
        required
        value={draft.heightMm}
        error={errors.labelHeightMm}
        onChange={(heightMm) => {
          onChange({ heightMm });
        }}
      />
    </>
  );
}

function PrinterFields({ draft, errors, isLocked, onChange }: PrinterFieldsProps) {
  const t = useMessages();
  return (
    <>
      <TextField
        name="name"
        labelKey="labelling.printers.form.name"
        required
        value={draft.name}
        error={errors.name}
        disabled={isLocked}
        onChange={(name) => {
          onChange({ name });
        }}
      />
      <TextField
        name="host"
        labelKey="labelling.printers.form.host"
        hint={t('labelling.printers.form.host.hint')}
        inputMode="decimal"
        required
        value={draft.host}
        error={errors.host}
        disabled={isLocked}
        onChange={(host) => {
          onChange({ host });
        }}
      />
      <LookupSelect
        name="dpi"
        labelKey="labelling.printers.form.dpi"
        required
        value={draft.dpi}
        error={errors.dpi}
        disabled={isLocked}
        options={printerResolutions.map((dpi) => ({
          value: String(dpi),
          label: t('labelling.printers.dpi', { dpi }),
        }))}
        onChange={(dpi) => {
          onChange({ dpi });
        }}
      />
      <LabelSizeFields draft={draft} errors={errors} onChange={onChange} />
      <SwitchField
        labelKey="labelling.printers.form.active"
        hint={t('labelling.printers.form.active.hint')}
        checked={draft.active}
        disabled={isLocked}
        onChange={(active) => {
          onChange({ active });
        }}
      />
    </>
  );
}

/** Registers a printer or changes one. A refusal stays in the drawer with what was typed. */
export function PrinterFormDrawer(props: PrinterFormDrawerProps) {
  const { printer, onClose } = props;
  const t = useMessages();
  const formId = useId();
  const [draft, setDraft] = useState(() => draftOf(printer));
  const request = useSavePrinter(props);

  function submit(event: FormEvent) {
    event.preventDefault();
    void request.save(draft);
  }

  return (
    <EntityDrawer
      open
      mode={printer === null ? 'create' : 'edit'}
      title={
        printer === null
          ? t('labelling.printers.form.createTitle')
          : t('labelling.printers.form.editTitle', { name: printer.name })
      }
      formId={formId}
      busy={request.isBusy}
      onClose={onClose}
    >
      <form id={formId} onSubmit={submit} noValidate>
        {request.summary === null ? null : <InlineAlert tone="error" title={request.summary} />}
        <PrinterFields
          draft={draft}
          errors={request.errors}
          isLocked={request.isLocked}
          onChange={(values) => {
            setDraft((current) => ({ ...current, ...values }));
          }}
        />
      </form>
    </EntityDrawer>
  );
}
