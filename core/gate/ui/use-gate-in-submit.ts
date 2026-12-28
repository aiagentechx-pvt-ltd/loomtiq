import { useState } from 'react';
import { recordGateInSchema, type RecordGateInInput } from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { fieldErrorsOf } from './field-errors';
import type { GateApi } from './gate-api';
import { checksPayload, type ChecksDraft } from './security-checklist';
import { visitDetailsPayload, type VisitDetailsDraft } from './visit-detail-fields';
import type { VisitPhoto } from './visit-photos';

export interface GateInDraft {
  selected: ReadonlySet<string>;
  vehicleRef: string;
  driverName: string;
  details: VisitDetailsDraft;
  checks: ChecksDraft;
  photos: readonly VisitPhoto[];
  defaultWeightUnit: string;
  letInNote: string;
  /** Null while the vehicle waits for a door. */
  dockDoorId: string | null;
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
function gateInBody(draft: GateInDraft, letInStopId: string | undefined) {
  const letInNote = draft.letInNote.trim();
  return {
    ...(letInStopId === undefined ? {} : { gateStopId: letInStopId }),
    ...(letInNote === '' ? {} : { letInNote }),
    ...(draft.dockDoorId === null ? {} : { dockDoorId: draft.dockDoorId }),
    vehicleRef: draft.vehicleRef,
    driverName: draft.driverName,
    expectedReceiptIds: [...draft.selected],
    details: gateInDetails(draft),
  };
}

/** Why the last gate-in was not saved. The code is null when the server did not judge it. */
export interface GateInRefusal {
  code: string | null;
  message: string;
  sentReceiptIds: readonly string[];
  sentDockDoorId?: string;
}

/** Makes the command of what was typed, and says which fields stop it. */
function useNewGateIn(draft: GateInDraft, letInStopId: string | undefined) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** The command the form makes, or null when a field stops it. */
  function newCommand(): RecordGateInInput | null {
    const body = gateInBody(draft, letInStopId);
    const parsed = recordGateInSchema.safeParse({
      commandId: ids.commandIdFor(JSON.stringify(body)),
      businessDate: branchPlainDate(new Date(), timeZone),
      ...body,
    });
    const errors = parsed.success ? {} : fieldErrorsOf(parsed.error);
    setFieldErrors(
      draft.selected.size === 0
        ? { ...errors, expectedReceiptIds: t('gate.in.receiptNeeded') }
        : errors,
    );
    return parsed.data ?? null;
  }

  return { fieldErrors, newCommand, finishIntent: ids.finish };
}

/**
 * The one gate-in command of what was typed. While its result is not known (`held`), the form is
 * locked and the next press sends the same command, with its id and its business date.
 */
export function useGateInSubmit(
  args: GateInDraft & {
    api: GateApi;
    /** The held vehicle this gate-in lets in. */
    letInStopId: string | undefined;
    onRecorded: () => void;
    onRefused: (() => void) | undefined;
    clearForm: () => void;
  },
) {
  const { fieldErrors, newCommand, finishIntent } = useNewGateIn(args, args.letInStopId);
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'gate.gateIn',
    schema: recordGateInSchema,
  });
  const [refusal, setRefusal] = useState<GateInRefusal | null>(null);
  const [busy, setBusy] = useState(false);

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
        setRefusal({
          ...result.failure,
          sentReceiptIds: command.expectedReceiptIds,
          sentDockDoorId: command.dockDoorId,
        });
        args.onRefused?.();
        return;
      }
      finishIntent();
      args.clearForm();
      args.onRecorded();
    } catch (error) {
      setRefusal({ code: null, message: notJudgedWords(error), sentReceiptIds: [] });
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
    /** The door the held gate-in names. */
    heldDockDoorId: held?.dockDoorId,
    isHeld: held !== null,
    submit,
    drop: () => {
      dropOffer();
      setRefusal(null);
    },
  };
}
