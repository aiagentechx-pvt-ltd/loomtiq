import { useEffect, useState } from 'react';
import { gateLimits, type GateStop, type GateStopReason } from '@loomtiq/contracts';
import {
  HeldCommandNotice,
  InlineAlert,
  LockedFields,
  SectionCard,
  TextField,
  type LookupOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  ArrivalScan,
  type FindGatePass,
  type GateInPreset,
  type VerifiedPass,
} from './arrival-scan';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { GateInFooter } from './gate-in-footer';
import { LetInBanner } from './let-in-banner';
import { ReceiptPicker, toggled, type ReceiptChoice } from './receipt-picker';
import { SecurityChecklist, type ChecksDraft } from './security-checklist';
import { VerifiedCard } from './verified-card';
import {
  emptyVisitDetails,
  SealChip,
  VisitDetailFields,
  type VisitDetailsDraft,
  type WeightUnitsFailed,
} from './visit-detail-fields';
import { useGateInSubmit } from './use-gate-in-submit';
import { useHeldReceiptWords } from './use-held-receipt-words';
import { useVisitPhotos } from './use-visit-photos';
import { VisitPhotos, type GatePhotoUpload } from './visit-photos';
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
  /** The held vehicle to let in: the form opens with its vehicle, driver and receipts. */
  letIn?: LetIn;
  /** The vehicles held now, to name the one that already has a receipt. */
  heldStops?: readonly GateStop[];
  onRecorded: () => void;
  onRefused?: () => void;
  /** Says when a gate-in is being sent or its result is not known, so that nothing replaces the form. */
  onLockedChange?: (isLocked: boolean) => void;
}

/** What the fields need of the card's props. */
type GateInPorts = Pick<
  GateInFormProps,
  'findGatePass' | 'weightUnits' | 'weightUnitsFailed' | 'weightTolerance' | 'uploadPhoto' | 'letIn'
>;

export interface LetIn {
  stop: GateStop;
  reasons: readonly GateStopReason[];
  onCancel: () => void;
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
  choices: readonly ReceiptChoice[],
  added: readonly ReceiptChoice[],
): ReceiptChoice[] {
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

/** The receipts of a held vehicle as choices: the stop knows their numbers, not their suppliers. */
function useStopReceipts(stop: GateStop | undefined): readonly ReceiptChoice[] {
  const t = useMessages();
  return (stop?.expectedReceipts ?? []).map((receipt) => ({
    expectedReceiptId: receipt.id,
    expectedReceiptNumber: receipt.number ?? t('gate.stop.receiptHidden'),
  }));
}

/** The receipts the guard can tick: the loaded ones, and those a stop, a scan or a pass named. */
function useChoices(choices: readonly ExpectedReceiptChoice[], named: readonly ReceiptChoice[]) {
  const [addedChoices, setAddedChoices] = useState<readonly ReceiptChoice[]>([]);

  function addChoice(choice: ReceiptChoice) {
    setAddedChoices((current) =>
      current.some((added) => added.expectedReceiptId === choice.expectedReceiptId)
        ? current
        : [...current, choice],
    );
  }

  return {
    allChoices: withAddedChoices(choices, [...named, ...addedChoices]),
    addChoice,
    clearAddedChoices: () => setAddedChoices([]),
  };
}

/** Everything the form holds. It starts from the held vehicle when there is one to let in. */
function useGateInFields(choices: readonly ExpectedReceiptChoice[], stop: GateStop | undefined) {
  const stopReceipts = useStopReceipts(stop);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(stopReceipts.map((receipt) => receipt.expectedReceiptId)),
  );
  const [vehicleRef, setVehicleRef] = useState(stop?.vehicleRef ?? '');
  const [driverName, setDriverName] = useState(stop?.driverName ?? '');
  const [letInNote, setLetInNote] = useState('');
  const [details, setDetails] = useState<VisitDetailsDraft>(emptyVisitDetails);
  const attachments = useAttachments();
  const { allChoices, addChoice, clearAddedChoices } = useChoices(choices, stopReceipts);
  const [verified, setVerified] = useState<VerifiedPass | null>(null);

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
    setSelected(toggled(selected, id));
  }

  function clear() {
    setSelected(new Set());
    setVehicleRef('');
    setDriverName('');
    setLetInNote('');
    setDetails(emptyVisitDetails);
    attachments.clearAttachments();
    clearAddedChoices();
    setVerified(null);
  }

  return {
    selected,
    vehicleRef,
    driverName,
    letInNote,
    details,
    ...attachments,
    allChoices,
    verified,
    setVehicleRef,
    setDriverName,
    setLetInNote,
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
  refusalWords: ReturnType<typeof useHeldReceiptWords>;
}) {
  const t = useMessages();
  const { submitState } = props;
  const { refusal } = submitState;
  return (
    <>
      {refusal ? (
        <InlineAlert tone="error" title={props.refusalWords(refusal, refusal.sentReceiptIds)} />
      ) : null}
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
  props: GateInPorts & {
    fields: ReturnType<typeof useGateInFields>;
    defaultWeightUnit: string;
    errors: Record<string, string>;
  },
) {
  const { fields, errors, letIn } = props;
  return (
    <>
      {letIn ? (
        <LetInBanner
          {...letIn}
          note={fields.letInNote}
          noteError={errors.letInNote}
          onNoteChange={fields.setLetInNote}
        />
      ) : null}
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
        maxCount={gateLimits.photosPerVisitMax}
        uploadPhoto={props.uploadPhoto}
        onChange={fields.visitPhotos.setPhotos}
        onPendingChange={fields.visitPhotos.setPendingUploads}
      />
    </>
  );
}

/** The New gate-in card: scan or pick receipts, type vehicle, driver and details, press Gate in. */
export function GateInForm(props: GateInFormProps) {
  const { api, choices, heldStops = [], onRecorded, onRefused, onLockedChange, ...ports } = props;
  const t = useMessages();
  const fields = useGateInFields(choices, ports.letIn?.stop);
  const letInStopId = ports.letIn?.stop.id;
  // The gate-in may name the receipts of the stop it lets in, so a refusal is about another stop.
  const otherStops = heldStops.filter((stop) => stop.id !== letInStopId);
  const refusalWords = useHeldReceiptWords(fields.allChoices, otherStops);
  const defaultWeightUnit = ports.weightUnits?.[0]?.value ?? '';
  const submitState = useGateInSubmit({
    api,
    ...fields,
    defaultWeightUnit,
    letInStopId,
    onRecorded,
    onRefused,
    clearForm: fields.clear,
  });
  const { isLocked } = submitState;
  useEffect(() => onLockedChange?.(isLocked), [isLocked, onLockedChange]);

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
      <LockedFields isLocked={isLocked}>
        <GateInFields
          {...ports}
          fields={fields}
          defaultWeightUnit={defaultWeightUnit}
          errors={submitState.fieldErrors}
        />
      </LockedFields>
      <SubmitSection
        pendingUploads={fields.visitPhotos.pendingUploads}
        submitState={submitState}
        refusalWords={refusalWords}
      />
    </SectionCard>
  );
}
