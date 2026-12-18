import { useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { FormDialog, LookupSelect, TextField, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { AssignmentPlace } from './admin-api';
import type { DeviceApi } from './device-api';

export interface DeviceEnrolDialogProps {
  api: DeviceApi;
  places: readonly AssignmentPlace[];
  onClose: () => void;
  /** The device made, and its credential, which is null when a repeat of the command answered. */
  onEnrolled: (device: DeviceData, credential: string | null) => void;
}

/** Mount it to ask; unmount it to close and forget what was typed. Asks for a branch and a place label, then enrols. A refusal stays in the dialog. */
export function DeviceEnrolDialog({ api, places, onClose, onEnrolled }: DeviceEnrolDialogProps) {
  const t = useMessages();
  const intents = useIntentCommandId();
  const [branchId, setBranchId] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enrol() {
    if (branchId === '' || busy) {
      return;
    }
    const label = locationLabel.trim();
    setBusy(true);
    setError(null);
    try {
      const result = await api.enrolDevice({
        commandId: intents.commandIdFor(`enrol:${branchId}:${label}`),
        branchId,
        locationLabel: label === '' ? null : label,
      });
      if (!result.ok) {
        setError(result.failure.message);
        return;
      }
      intents.finish();
      const { deviceCredential, ...device } = result.data;
      onEnrolled(device, deviceCredential);
    } catch {
      setError(t('access.devices.error.enrol'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormDialog
      open
      title={t('access.devices.enrol')}
      confirmLabel={t('access.devices.enrol')}
      confirmDisabled={branchId === ''}
      busy={busy}
      onConfirm={() => void enrol()}
      onCancel={onClose}
    >
      <p>{t('access.devices.enrol.intro')}</p>
      {error ? <p role="alert">{error}</p> : null}
      <EnrolFields
        places={places}
        branchId={branchId}
        locationLabel={locationLabel}
        onBranch={setBranchId}
        onLocation={setLocationLabel}
      />
    </FormDialog>
  );
}

interface EnrolFieldsProps {
  places: readonly AssignmentPlace[];
  branchId: string;
  locationLabel: string;
  onBranch: (branchId: string) => void;
  onLocation: (locationLabel: string) => void;
}

function EnrolFields({ places, branchId, locationLabel, onBranch, onLocation }: EnrolFieldsProps) {
  return (
    <>
      <LookupSelect
        name="branchId"
        labelKey="access.assignment.branch"
        required
        value={branchId}
        options={places.map((place) => ({ value: place.id, label: place.name }))}
        onChange={onBranch}
      />
      <TextField
        name="locationLabel"
        labelKey="access.devices.location"
        optional
        value={locationLabel}
        onChange={onLocation}
      />
    </>
  );
}
