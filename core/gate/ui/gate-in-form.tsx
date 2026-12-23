import { useState } from 'react';
import type { ZodError } from 'zod';
import { recordGateInSchema, type RecordGateInInput } from '@loomtiq/contracts';
import {
  branchPlainDate,
  Checkbox,
  HeldCommandNotice,
  InlineAlert,
  LockedFields,
  SectionCard,
  TextField,
  useHeldCommand,
  useIntentCommandId,
  type LookupOption,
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
import { checksPayload, SecurityChecklist, type ChecksDraft } from './security-checklist';
import { VerifiedCard } from './verified-card';
import {
  emptyVisitDetails,
  SealChip,
  VisitDetailFields,
  visitDetailsPayload,
  type VisitDetailsDraft,
  type WeightUnitsFailed,
} from './visit-detail-fields';
import { useVisitPhotos } from './use-visit-photos';
import { VisitPhotos, type GatePhotoUpload, type VisitPhoto } from './visit-photos';
import type { GateWeightTolerance } from './weight-variance';

export interface GateInFormProps {
  api: GateApi;
  choices: readonly ExpectedReceiptChoice[];
  /** Without it the card has no scan field. */
  findGatePass?: FindGatePass;
  /** The units a weight may be typed in; without them the weight fields are off. */
  weightUnits?: readonly LookupOption[];
  /** Set when the units could not be read; the card says so and offers a retry. */
  weightUnitsFailed?: WeightUnitsFailed;
  /** Without it the weight variance shows no verdict. */
  weightTolerance?: GateWeightTolerance;
  /** Without it the photo control is off with a reason. */
  uploadPhoto?: GatePhotoUpload;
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

function fieldErrorsOf(error: ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.join('.') || 'form';
    if (!errors[field]) errors[field] = issue.message;
  }
  return errors;
}

interface GateInDraft {
  selected: ReadonlySet<string>;
  vehicleRef: string;
  driverName: string;
  details: VisitDetailsDraft;
  checks: ChecksDraft;
  photos: readonly VisitPhoto[];
  defaultWeightUnit: string;
}

/** The `details` of the command: what was typed, the answers of the checklist and the photo ids. */
function gateInDetails(draft: GateInDraft) {
  return {
    ...visitDetailsPayload(draft.details, draft.defaultWeightUnit),
    checks: checksPayload(draft.checks),
    photoFileIds: draft.photos.map((photo) => photo.id),
  };
}

/** Everything the command carries except its id and its date. */
function gateInBody(draft: GateInDraft) {
  return {
    vehicleRef: draft.vehicleRef,
    driverName: draft.driverName,
    expectedReceiptIds: [...draft.selected],
    details: gateInDetails(draft),
  };
}

/**
 * The one gate-in command of what was typed. While its result is not known (`held`), the form is
 * locked and the next press sends the same command, with its id and its business date.
 */
function useGateInSubmit(
  args: GateInDraft & { api: GateApi; onRecorded: () => void; clearForm: () => void },
) {
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'gate.gateIn',
    schema: recordGateInSchema,
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** The command the form makes, or null when a field stops it. */
  function newCommand(): RecordGateInInput | null {
    const body = gateInBody(args);
    const parsed = recordGateInSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify(body)),
      businessDate: branchPlainDate(new Date(), timeZone),
      ...body,
    });
    setFieldErrors(parsed.success ? {} : fieldErrorsOf(parsed.error));
    return parsed.data ?? null;
  }

  async function submit() {
    setRefusal(null);
    const command = held ?? newCommand();
    if (command === null) {
      return;
    }
    setBusy(true);
    try {
      const result = await send(command, (sent) => args.api.recordGateIn(sent));
      if (!result.ok) {
        setRefusal(result.failure.message);
        return;
      }
      ids.finish();
      args.clearForm();
      args.onRecorded();
    } catch (error) {
      setRefusal(notJudgedWords(error));
    } finally {
      setBusy(false);
    }
  }

  return {
    fieldErrors,
    refusal,
    busy,
    isLocked: busy || held !== null,
    offer,
    /** The vehicle the held gate-in names. */
    heldVehicleRef: held?.vehicleRef,
    submit,
    drop: () => {
      dropOffer();
      setRefusal(null);
    },
  };
}

function VehicleField(props: {
  vehicleRef: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <div className="lq-form-grid">
      <TextField
        labelKey="gate.in.vehicle"
        name="vehicleRef"
        value={props.vehicleRef}
        required
        error={props.error}
        onChange={props.onChange}
      />
    </div>
  );
}

function withAddedChoices(
  choices: readonly ExpectedReceiptChoice[],
  added: readonly ExpectedReceiptChoice[],
): ExpectedReceiptChoice[] {
  const known = new Set(choices.map((choice) => choice.expectedReceiptId));
  return [...choices, ...added.filter((choice) => !known.has(choice.expectedReceiptId))];
}

/** The security checks and the photos the guard has added to the visit. */
function useAttachments() {
  const [checks, setChecks] = useState<ChecksDraft>(null);
  const visitPhotos = useVisitPhotos();

  function clearAttachments() {
    setChecks(null);
    visitPhotos.clear();
  }

  return { checks, visitPhotos, photos: visitPhotos.photos, setChecks, clearAttachments };
}

function useGateInFields(choices: readonly ExpectedReceiptChoice[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [vehicleRef, setVehicleRef] = useState('');
  const [driverName, setDriverName] = useState('');
  const [details, setDetails] = useState<VisitDetailsDraft>(emptyVisitDetails);
  const attachments = useAttachments();
  const [addedChoices, setAddedChoices] = useState<readonly ExpectedReceiptChoice[]>([]);
  const [verified, setVerified] = useState<VerifiedPass | null>(null);

  const allChoices = withAddedChoices(choices, addedChoices);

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
    // The seal is typed from the vehicle; filling it from the pass would compare the pass with itself.
    setDetails((current) => ({ ...current, sealRef: '' }));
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
    setDetails(emptyVisitDetails);
    attachments.clearAttachments();
    setAddedChoices([]);
    setVerified(null);
  }

  return {
    selected,
    vehicleRef,
    driverName,
    details,
    ...attachments,
    allChoices,
    verified,
    setVehicleRef,
    setDriverName,
    setDetails,
    applyPreset,
    applyVerified,
    toggle,
    clear,
  };
}

/** The scan field, the verified pass with its checks, or the receipt checkboxes when no pass is verified. */
function ReceiptSection(props: {
  fields: ReturnType<typeof useGateInFields>;
  findGatePass: FindGatePass | undefined;
  error: string | undefined;
}) {
  const { fields } = props;
  return (
    <>
      {props.findGatePass ? (
        <ArrivalScan
          choices={fields.allChoices}
          findGatePass={props.findGatePass}
          onPreset={fields.applyPreset}
          onVerified={fields.applyVerified}
        />
      ) : null}
      {fields.verified ? (
        <VerifiedCard
          verified={fields.verified}
          extraChips={
            <SealChip typed={fields.details.sealRef} passSealRef={fields.verified.pass.sealRef} />
          }
        />
      ) : (
        <ReceiptPicker
          choices={fields.allChoices}
          selected={fields.selected}
          error={props.error}
          onToggle={fields.toggle}
        />
      )}
    </>
  );
}

/** What the last send left to say, and the footer with Gate in. */
function SubmitSection(props: {
  pendingUploads: number;
  submitState: ReturnType<typeof useGateInSubmit>;
}) {
  const t = useMessages();
  const { submitState } = props;
  return (
    <>
      {submitState.refusal ? <InlineAlert tone="error" title={submitState.refusal} /> : null}
      <GateInFooter
        busy={submitState.busy}
        waitReason={props.pendingUploads > 0 ? t('gate.photos.uploading') : undefined}
        onGateIn={() => void submitState.submit()}
      />
    </>
  );
}

/** Everything the guard types, ticks and photographs. */
function GateInFields(
  props: Omit<GateInFormProps, 'api' | 'choices' | 'onRecorded'> & {
    fields: ReturnType<typeof useGateInFields>;
    defaultWeightUnit: string;
    errors: Record<string, string>;
  },
) {
  const { fields, errors } = props;
  return (
    <>
      <ReceiptSection
        fields={fields}
        findGatePass={props.findGatePass}
        error={errors.expectedReceiptIds}
      />
      <VehicleField
        vehicleRef={fields.vehicleRef}
        error={errors.vehicleRef}
        onChange={fields.setVehicleRef}
      />
      <VisitDetailFields
        details={fields.details}
        weightUnits={props.weightUnits}
        weightUnitsFailed={props.weightUnitsFailed}
        defaultWeightUnit={props.defaultWeightUnit}
        weightTolerance={props.weightTolerance}
        errors={errors}
        onChange={fields.setDetails}
      >
        <TextField
          labelKey="gate.in.driver"
          name="driverName"
          value={fields.driverName}
          required
          error={errors.driverName}
          onChange={fields.setDriverName}
        />
      </VisitDetailFields>
      <SecurityChecklist ticked={fields.checks} onChange={fields.setChecks} />
      <VisitPhotos
        key={fields.visitPhotos.controlKey}
        photos={fields.photos}
        uploadPhoto={props.uploadPhoto}
        onChange={fields.visitPhotos.setPhotos}
        onPendingChange={fields.visitPhotos.setPendingUploads}
      />
    </>
  );
}

/** The New gate-in card: scan or pick receipts, type vehicle, driver and details, press Gate in. */
export function GateInForm({ api, choices, onRecorded, ...ports }: GateInFormProps) {
  const t = useMessages();
  const fields = useGateInFields(choices);
  const defaultWeightUnit = ports.weightUnits?.[0]?.value ?? '';
  const submitState = useGateInSubmit({
    api,
    selected: fields.selected,
    vehicleRef: fields.vehicleRef,
    driverName: fields.driverName,
    details: fields.details,
    checks: fields.checks,
    photos: fields.photos,
    defaultWeightUnit,
    onRecorded,
    clearForm: fields.clear,
  });

  return (
    <SectionCard title={t('gate.in.title')}>
      <HeldCommandNotice
        offer={submitState.offer}
        subject={submitState.heldVehicleRef}
        note={t('gate.resendNote')}
        isBusy={submitState.busy}
        onSendAgain={() => void submitState.submit()}
        onDrop={submitState.drop}
      />
      <LockedFields isLocked={submitState.isLocked}>
        <GateInFields
          {...ports}
          fields={fields}
          defaultWeightUnit={defaultWeightUnit}
          errors={submitState.fieldErrors}
        />
      </LockedFields>
      <SubmitSection pendingUploads={fields.visitPhotos.pendingUploads} submitState={submitState} />
    </SectionCard>
  );
}
