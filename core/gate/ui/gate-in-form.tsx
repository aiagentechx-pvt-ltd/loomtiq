import { useId, useState } from 'react';
import { recordGateInSchema } from '@loomtiq/contracts';
import {
  branchPlainDate,
  Button,
  Checkbox,
  InlineAlert,
  TextField,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';

export interface GateInFormProps {
  api: GateApi;
  choices: readonly ExpectedReceiptChoice[];
  onRecorded: () => void;
}

function choiceLabel(choice: ExpectedReceiptChoice): string {
  return `${choice.expectedReceiptNumber} · ${choice.supplier.code} ${choice.supplier.name}`;
}

function ReceiptPicker(props: {
  choices: readonly ExpectedReceiptChoice[];
  selected: ReadonlySet<string>;
  error: string | undefined;
  onToggle: (id: string) => void;
}) {
  const t = useMessages();
  return (
    <fieldset>
      <legend>{t('gate.in.expectedReceipts')}</legend>
      {props.choices.map((choice) => (
        <Checkbox
          key={choice.expectedReceiptId}
          checked={props.selected.has(choice.expectedReceiptId)}
          onChange={() => props.onToggle(choice.expectedReceiptId)}
        >
          {choiceLabel(choice)}
        </Checkbox>
      ))}
      {props.error ? <p className="lq-field-error">{props.error}</p> : null}
    </fieldset>
  );
}

function useGateInSubmit(args: {
  api: GateApi;
  selected: ReadonlySet<string>;
  vehicleRef: string;
  driverName: string;
  onRecorded: () => void;
  clearForm: () => void;
}) {
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const expectedReceiptIds = [...args.selected];
    const commandId = ids.commandIdFor(
      JSON.stringify({
        vehicleRef: args.vehicleRef,
        driverName: args.driverName,
        expectedReceiptIds,
      }),
    );
    const parsed = recordGateInSchema.safeParse({
      commandId,
      businessDate: branchPlainDate(new Date(), timeZone),
      vehicleRef: args.vehicleRef,
      driverName: args.driverName,
      expectedReceiptIds,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path.join('.') || 'form';
        if (!next[field]) next[field] = issue.message;
      }
      setFieldErrors(next);
      setRefusal(null);
      return;
    }
    setFieldErrors({});
    setRefusal(null);
    setBusy(true);
    try {
      const result = await args.api.recordGateIn(parsed.data);
      if (!result.ok) {
        setRefusal(result.failure.message);
        return;
      }
      ids.finish();
      args.clearForm();
      args.onRecorded();
    } finally {
      setBusy(false);
    }
  }

  return { fieldErrors, refusal, busy, submit };
}

function VehicleFields(props: {
  vehicleRef: string;
  driverName: string;
  vehicleError: string | undefined;
  driverError: string | undefined;
  onVehicle: (value: string) => void;
  onDriver: (value: string) => void;
}) {
  return (
    <div className="lq-form-grid">
      <TextField
        labelKey="gate.in.vehicle"
        name="vehicleRef"
        value={props.vehicleRef}
        required
        error={props.vehicleError}
        onChange={props.onVehicle}
      />
      <TextField
        labelKey="gate.in.driver"
        name="driverName"
        value={props.driverName}
        required
        error={props.driverError}
        onChange={props.onDriver}
      />
    </div>
  );
}

/** The New gate-in card: pick receipts, type vehicle and driver, press Gate in. */
export function GateInForm({ api, choices, onRecorded }: GateInFormProps) {
  const t = useMessages();
  const groupId = useId();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [vehicleRef, setVehicleRef] = useState('');
  const [driverName, setDriverName] = useState('');
  const submitState = useGateInSubmit({
    api,
    selected,
    vehicleRef,
    driverName,
    onRecorded,
    clearForm: () => {
      setSelected(new Set());
      setVehicleRef('');
      setDriverName('');
    },
  });

  return (
    <section className="lq-section-card" aria-labelledby={groupId}>
      <h2 id={groupId} className="lq-section-card-title">
        {t('gate.in.title')}
      </h2>
      <div className="lq-section-card-body">
        <ReceiptPicker
          choices={choices}
          selected={selected}
          error={submitState.fieldErrors.expectedReceiptIds}
          onToggle={(id) => {
            const next = new Set(selected);
            if (!next.delete(id)) next.add(id);
            setSelected(next);
          }}
        />
        <VehicleFields
          vehicleRef={vehicleRef}
          driverName={driverName}
          vehicleError={submitState.fieldErrors.vehicleRef}
          driverError={submitState.fieldErrors.driverName}
          onVehicle={setVehicleRef}
          onDriver={setDriverName}
        />
        {submitState.refusal ? <InlineAlert tone="error" title={submitState.refusal} /> : null}
        <div className="lq-sticky-actions">
          <Button primary disabled={submitState.busy} onClick={() => void submitState.submit()}>
            {t('gate.in.submit')}
          </Button>
        </div>
      </div>
    </section>
  );
}
