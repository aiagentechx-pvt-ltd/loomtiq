import { useState } from 'react';
import { deviceLocationLimit, type DeviceData } from '@loomtiq/contracts';
import { FormDialog, LookupSelect, TextField, type useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DeviceApi, DevicePlace } from './device-api';
import { placeFailure } from './failure';

const ENROL_FIELDS = ['branchId', 'locationLabel'] as const;

type FieldErrors = Partial<Record<(typeof ENROL_FIELDS)[number], string>>;

export interface DeviceEnrolDialogProps {
  api: DeviceApi;
  /** The active branches a device may be added to. */
  places: readonly DevicePlace[];
  /** Owned by the screen, so the command id outlives this dialog. */
  intents: ReturnType<typeof useIntentCommandId>;
  onClose: () => void;
  /** The device made, and its credential, which is null when a repeat of the command answered. */
  onEnrolled: (device: DeviceData, credential: string | null) => void;
}

interface EnrolAnswer {
  busy: boolean;
  summary: string | null;
  fieldErrors: FieldErrors;
  enrol: (branchId: string, label: string) => Promise<void>;
}

/** Sends the enrolment. A retry of the same branch and label reuses its command id, so a lost answer never adds the device twice. */
function useEnrol(
  api: DeviceApi,
  intents: DeviceEnrolDialogProps['intents'],
  onEnrolled: DeviceEnrolDialogProps['onEnrolled'],
): EnrolAnswer {
  const t = useMessages();
  const [summary, setSummary] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  async function enrol(branchId: string, label: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    setSummary(null);
    setFieldErrors({});
    try {
      const result = await api.enrolDevice({
        commandId: intents.commandIdFor(`enrol:${branchId}:${label}`),
        branchId,
        locationLabel: label === '' ? null : label,
      });
      if (!result.ok) {
        const placed = placeFailure(result.failure, ENROL_FIELDS);
        setFieldErrors(placed.errors);
        setSummary(placed.summary);
        return;
      }
      intents.finish();
      const { deviceCredential, ...device } = result.data;
      onEnrolled(device, deviceCredential);
    } catch {
      setSummary(t('access.devices.error.enrol'));
    } finally {
      setBusy(false);
    }
  }

  return { busy, summary, fieldErrors, enrol };
}

/** Mount it to ask; unmount it to close and forget what was typed. Asks for a branch and a place label, then enrols. A refusal stays in the dialog. */
export function DeviceEnrolDialog({
  api,
  places,
  intents,
  onClose,
  onEnrolled,
}: DeviceEnrolDialogProps) {
  const t = useMessages();
  const request = useEnrol(api, intents, onEnrolled);
  const [branchId, setBranchId] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const label = locationLabel.trim();
  const tooLong = label.length > deviceLocationLimit;
  const errors: FieldErrors = tooLong
    ? {
        ...request.fieldErrors,
        locationLabel: t('access.devices.error.locationTooLong', { limit: deviceLocationLimit }),
      }
    : request.fieldErrors;

  return (
    <FormDialog
      open
      title={t('access.devices.enrol')}
      confirmLabel={t('access.devices.enrol')}
      confirmDisabled={branchId === '' || tooLong}
      busy={request.busy}
      onConfirm={() => {
        if (branchId !== '' && !tooLong) {
          void request.enrol(branchId, label);
        }
      }}
      onCancel={onClose}
    >
      <p>{t('access.devices.enrol.intro')}</p>
      {request.summary ? <p role="alert">{request.summary}</p> : null}
      <EnrolFields
        places={places}
        branchId={branchId}
        locationLabel={locationLabel}
        errors={errors}
        onBranch={setBranchId}
        onLocation={setLocationLabel}
      />
    </FormDialog>
  );
}

interface EnrolFieldsProps {
  places: readonly DevicePlace[];
  branchId: string;
  locationLabel: string;
  errors: FieldErrors;
  onBranch: (branchId: string) => void;
  onLocation: (locationLabel: string) => void;
}

function EnrolFields({
  places,
  branchId,
  locationLabel,
  errors,
  onBranch,
  onLocation,
}: EnrolFieldsProps) {
  return (
    <>
      <LookupSelect
        name="branchId"
        labelKey="access.assignment.branch"
        required
        value={branchId}
        error={errors.branchId}
        options={places.map((place) => ({ value: place.id, label: place.name }))}
        onChange={onBranch}
      />
      <TextField
        name="locationLabel"
        labelKey="access.devices.location"
        optional
        value={locationLabel}
        error={errors.locationLabel}
        onChange={onLocation}
      />
    </>
  );
}
