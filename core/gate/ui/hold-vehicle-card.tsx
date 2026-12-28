import { useState } from 'react';
import { z } from 'zod';
import {
  gateStopErrors,
  gateStopLimits,
  holdVehicleSchema,
  type GateStop,
  type GateStopReason,
} from '@loomtiq/contracts';
import {
  ActionBar,
  Button,
  DisabledReason,
  HeldCommandNotice,
  InlineAlert,
  LockedFields,
  SectionCard,
  TextField,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { fieldErrorsOf } from './field-errors';
import type { ExpectedReceiptChoice, GateApi } from './gate-api';
import { ReceiptPicker, toggled } from './receipt-picker';
import {
  emptyStopReason,
  StopReasonFields,
  stopReasonErrors,
  stopReasonPayload,
} from './stop-reason-fields';
import { useStopCommand, type StopFailure } from './use-stop-command';
import { useVisitPhotos } from './use-visit-photos';
import { VisitPhotos, type GatePhotoUpload } from './visit-photos';

/** The card's two actions send the same fields, so the kept command says which one was pressed. */
const pressedStopSchema = z.object({
  action: z.enum(['hold', 'reject']),
  command: holdVehicleSchema,
});

type PressedStop = z.infer<typeof pressedStopSchema>;
type StopAction = PressedStop['action'];

const savedWords = {
  hold: 'gate.stop.held',
  reject: 'gate.stop.rejected',
} as const satisfies Record<StopAction, MessageKey>;

export interface HoldVehicleCardProps {
  api: GateApi;
  choices: readonly ExpectedReceiptChoice[];
  /** What the edition lists. Without any the card is off and says so. */
  stopReasons?: readonly GateStopReason[];
  /** The vehicles held now, to name the one that already has a receipt. */
  heldStops: readonly GateStop[];
  canHold: boolean;
  /** May turn a vehicle away. */
  canTurnAway: boolean;
  uploadPhoto?: GatePhotoUpload;
  /** A vehicle was stopped, or a refusal says that the held list is out of date. */
  onChanged: () => void;
}

function useStopFields() {
  const [vehicleRef, setVehicleRef] = useState('');
  const [driverName, setDriverName] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState(emptyStopReason);
  const visitPhotos = useVisitPhotos();

  function clear() {
    setVehicleRef('');
    setDriverName('');
    setSelected(new Set());
    setReason(emptyStopReason);
    visitPhotos.clear();
  }

  return {
    vehicleRef,
    driverName,
    selected,
    reason,
    visitPhotos,
    setVehicleRef,
    setDriverName,
    toggleReceipt: (id: string) => setSelected((current) => toggled(current, id)),
    setReason,
    clear,
  };
}

type StopFields = ReturnType<typeof useStopFields>;

/** Everything the command carries except its id and its date. */
function stopBody(fields: StopFields) {
  return {
    vehicleRef: fields.vehicleRef,
    driverName: fields.driverName,
    expectedReceiptIds: [...fields.selected],
    photoFileIds: fields.visitPhotos.photos.map((photo) => photo.id),
    ...stopReasonPayload(fields.reason),
  };
}

function useStopSubmit(
  props: HoldVehicleCardProps & { reasons: readonly GateStopReason[]; fields: StopFields },
) {
  const { api, fields, reasons, onChanged } = props;
  const t = useMessages();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<PressedStop | null>(null);
  const sending = useStopCommand<PressedStop>({
    place: { place: 'gate.stop', schema: pressedStopSchema },
    post: ({ action, command }) =>
      action === 'hold' ? api.holdVehicle(command) : api.turnVehicleAway(command),
    onSaved: (pressed) => {
      setSaved(pressed);
      fields.clear();
      onChanged();
    },
    onRefused: onChanged,
  });

  function press(action: StopAction) {
    setSaved(null);
    if (sending.held) {
      void sending.submit(sending.held);
      return;
    }
    sending.clearFailure();
    const body = stopBody(fields);
    const parsed = holdVehicleSchema.safeParse({
      ...sending.envelopeFor({ action, body }),
      ...body,
    });
    const errors = {
      ...(parsed.success ? {} : fieldErrorsOf(parsed.error)),
      ...stopReasonErrors(t, fields.reason, reasons),
    };
    setFieldErrors(errors);
    if (parsed.success && Object.keys(errors).length === 0) {
      void sending.submit({ action, command: parsed.data });
    }
  }

  return { ...sending, fieldErrors, saved, press };
}

type StopSubmit = ReturnType<typeof useStopSubmit>;

/**
 * The server names no receipt in this refusal, so the held list tells which one it is. A person who
 * may not see that list learns it when the command named only one.
 */
function useRefusalWords({ choices, heldStops }: HoldVehicleCardProps) {
  const t = useMessages();
  return (failure: StopFailure<PressedStop>): string => {
    if (failure.code !== gateStopErrors.expectedReceiptHeld.code) {
      return failure.message;
    }
    const { expectedReceiptIds } = failure.command.command;
    for (const stop of heldStops) {
      const receipt = stop.expectedReceipts.find((entry) => expectedReceiptIds.includes(entry.id));
      if (receipt?.number) {
        return t('gate.stop.receiptHeld', { number: receipt.number, vehicle: stop.vehicleRef });
      }
    }
    const [onlyId, ...otherIds] = expectedReceiptIds;
    const named = choices.find((choice) => choice.expectedReceiptId === onlyId);
    return named && otherIds.length === 0
      ? t('gate.stop.receiptHeldSomewhere', { number: named.expectedReceiptNumber })
      : failure.message;
  };
}

function StopFieldList(
  props: HoldVehicleCardProps & {
    reasons: readonly GateStopReason[];
    fields: StopFields;
    errors: Record<string, string>;
  },
) {
  const { fields, errors } = props;
  return (
    <>
      <div className="lq-form-grid">
        <TextField
          labelKey="gate.in.vehicle"
          name="vehicleRef"
          value={fields.vehicleRef}
          required
          error={errors.vehicleRef}
          onChange={fields.setVehicleRef}
        />
        <TextField
          labelKey="gate.in.driver"
          name="driverName"
          value={fields.driverName}
          required
          error={errors.driverName}
          onChange={fields.setDriverName}
        />
      </div>
      <ReceiptPicker
        choices={props.choices}
        selected={fields.selected}
        error={errors.expectedReceiptIds}
        onToggle={fields.toggleReceipt}
      />
      <div className="lq-form-grid">
        <StopReasonFields
          reasons={props.reasons}
          draft={fields.reason}
          errors={errors}
          onChange={fields.setReason}
        />
      </div>
      <VisitPhotos
        key={fields.visitPhotos.controlKey}
        photos={fields.visitPhotos.photos}
        maxCount={gateStopLimits.photosPerStopMax}
        uploadPhoto={props.uploadPhoto}
        onChange={fields.visitPhotos.setPhotos}
        onPendingChange={fields.visitPhotos.setPendingUploads}
      />
    </>
  );
}

function StopActions(props: {
  canHold: boolean;
  canTurnAway: boolean;
  isUploading: boolean;
  submitState: StopSubmit;
}) {
  const t = useMessages();
  const { held, isBusy, press } = props.submitState;
  /** While a press has no known result, only the same action may be pressed again. */
  const isOff = (action: StopAction) => isBusy || (held !== null && held.action !== action);
  const reject = props.canTurnAway ? (
    <Button danger disabled={props.isUploading || isOff('reject')} onClick={() => press('reject')}>
      {t('gate.reject.label')}
    </Button>
  ) : null;
  const hold = props.canHold ? (
    <Button primary disabled={props.isUploading || isOff('hold')} onClick={() => press('hold')}>
      {t('gate.stop.hold')}
    </Button>
  ) : null;
  return (
    <ActionBar start={reject}>
      {props.isUploading ? <p className="lq-field-hint">{t('gate.photos.uploading')}</p> : null}
      {hold}
    </ActionBar>
  );
}

function StopForm(props: HoldVehicleCardProps & { reasons: readonly GateStopReason[] }) {
  const t = useMessages();
  const fields = useStopFields();
  const submitState = useStopSubmit({ ...props, fields });
  const refusalWords = useRefusalWords(props);
  const { held, offer, failure, saved } = submitState;
  return (
    <>
      <HeldCommandNotice
        offer={offer}
        subject={held?.command.vehicleRef}
        note={t('gate.resendNote')}
        isBusy={submitState.isBusy}
        onSendAgain={() => {
          if (held) submitState.press(held.action);
        }}
        onDrop={submitState.drop}
      />
      <LockedFields isLocked={submitState.isLocked}>
        <StopFieldList {...props} fields={fields} errors={submitState.fieldErrors} />
      </LockedFields>
      {failure ? <InlineAlert tone="error" title={refusalWords(failure)} /> : null}
      {saved ? (
        <InlineAlert
          tone="success"
          title={t(savedWords[saved.action], { vehicle: saved.command.vehicleRef })}
        />
      ) : null}
      <StopActions
        canHold={props.canHold}
        canTurnAway={props.canTurnAway}
        isUploading={fields.visitPhotos.pendingUploads > 0}
        submitState={submitState}
      />
    </>
  );
}

/**
 * A vehicle that is not let in: hold it at the gate, or turn it away at once. Both need a reason,
 * and a vehicle nobody expects names no receipt.
 */
export function HoldVehicleCard(props: HoldVehicleCardProps) {
  const t = useMessages();
  if (!props.canHold && !props.canTurnAway) {
    return null;
  }
  const titleKey = props.canHold ? 'gate.stop.hold' : 'gate.reject.label';
  return (
    <SectionCard title={t(titleKey)}>
      {props.stopReasons && props.stopReasons.length > 0 ? (
        <StopForm {...props} reasons={props.stopReasons} />
      ) : (
        <DisabledReason reason={t('gate.stop.noReasons')}>{t(titleKey)}</DisabledReason>
      )}
    </SectionCard>
  );
}
