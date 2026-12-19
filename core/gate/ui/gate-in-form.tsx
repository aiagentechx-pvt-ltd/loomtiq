import { useState } from 'react';
import { recordGateInSchema } from '@loomtiq/contracts';
import {
  branchPlainDate,
  Checkbox,
  InlineAlert,
  SectionCard,
  TextField,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import {
  ArrivalScan,
  type FindGatePass,
  type GateInPreset,
  type VerifiedPass,
} from './arrival-scan';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { GateInFooter } from './gate-in-footer';
import { VerifiedCard } from './verified-card';

export interface GateInFormProps {
  api: GateApi;
  choices: readonly ExpectedReceiptChoice[];
  /** Without it the card has no scan field. */
  findGatePass?: FindGatePass;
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

function useGateInFields(choices: readonly ExpectedReceiptChoice[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [vehicleRef, setVehicleRef] = useState('');
  const [driverName, setDriverName] = useState('');
  const [addedChoices, setAddedChoices] = useState<readonly ExpectedReceiptChoice[]>([]);
  const [verified, setVerified] = useState<VerifiedPass | null>(null);

  const known = new Set(choices.map((choice) => choice.expectedReceiptId));
  const allChoices = [
    ...choices,
    ...addedChoices.filter((choice) => !known.has(choice.expectedReceiptId)),
  ];

  function addChoice(choice: ExpectedReceiptChoice) {
    setAddedChoices((current) =>
      current.some((added) => added.expectedReceiptId === choice.expectedReceiptId)
        ? current
        : [...current, choice],
    );
  }

  function applyPreset(preset: GateInPreset) {
    addChoice(preset.choice);
    setSelected((current) => new Set(current).add(preset.choice.expectedReceiptId));
    setVerified(null);
  }

  /** The verified pass names the one receipt that comes in, so it replaces any ticked before. */
  function applyVerified(next: VerifiedPass) {
    addChoice(next.choice);
    setSelected(new Set([next.choice.expectedReceiptId]));
    setVehicleRef(next.pass.vehicleRef);
    setDriverName(next.pass.driverName);
    setVerified(next);
  }

  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }

  function clear() {
    setSelected(new Set());
    setVehicleRef('');
    setDriverName('');
    setAddedChoices([]);
    setVerified(null);
  }

  return {
    selected,
    vehicleRef,
    driverName,
    allChoices,
    verified,
    setVehicleRef,
    setDriverName,
    applyPreset,
    applyVerified,
    toggle,
    clear,
  };
}

/** The New gate-in card: scan or pick receipts, type vehicle and driver, press Gate in. */
export function GateInForm({ api, choices, findGatePass, onRecorded }: GateInFormProps) {
  const t = useMessages();
  const fields = useGateInFields(choices);
  const submitState = useGateInSubmit({
    api,
    selected: fields.selected,
    vehicleRef: fields.vehicleRef,
    driverName: fields.driverName,
    onRecorded,
    clearForm: fields.clear,
  });

  return (
    <SectionCard title={t('gate.in.title')}>
      {findGatePass ? (
        <ArrivalScan
          choices={fields.allChoices}
          findGatePass={findGatePass}
          onPreset={fields.applyPreset}
          onVerified={fields.applyVerified}
        />
      ) : null}
      {fields.verified ? <VerifiedCard verified={fields.verified} /> : null}
      {fields.verified ? null : (
        <ReceiptPicker
          choices={fields.allChoices}
          selected={fields.selected}
          error={submitState.fieldErrors.expectedReceiptIds}
          onToggle={fields.toggle}
        />
      )}
      <VehicleFields
        vehicleRef={fields.vehicleRef}
        driverName={fields.driverName}
        vehicleError={submitState.fieldErrors.vehicleRef}
        driverError={submitState.fieldErrors.driverName}
        onVehicle={fields.setVehicleRef}
        onDriver={fields.setDriverName}
      />
      {submitState.refusal ? <InlineAlert tone="error" title={submitState.refusal} /> : null}
      <GateInFooter busy={submitState.busy} onGateIn={() => void submitState.submit()} />
    </SectionCard>
  );
}
