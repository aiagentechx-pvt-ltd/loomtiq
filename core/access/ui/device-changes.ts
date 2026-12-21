import { useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ShownCredential } from './device-credential-dialog';
import type { Load } from './device-list-state';

/** What the screen shows after an action: a message, the credential once, and which dialog is open. */
export function useDeviceChanges(
  refresh: () => Promise<void>,
  setLoad: (update: (load: Load) => Load) => void,
) {
  const t = useMessages();
  /** Kept here, not in the dialog, so a lost answer followed by Close and Add again still reuses the command id. */
  const enrolIntent = useIntentCommandId();
  const [message, setMessage] = useState<string | null>(null);
  const [credential, setCredential] = useState<ShownCredential | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [revoking, setRevoking] = useState<DeviceData | null>(null);

  function putInList(device: DeviceData) {
    setLoad((current) =>
      current.kind === 'ready'
        ? { ...current, devices: current.devices.map((d) => (d.id === device.id ? device : d)) }
        : current,
    );
  }

  function showRevoked(device: DeviceData) {
    putInList(device);
    setRevoking(null);
    setMessage(t('access.devices.revoked'));
  }

  /** The device changed under the person: the list takes the server's version. A revoked one ends the question. */
  function showStale(device: DeviceData, changedBy: string) {
    putInList(device);
    if (device.state === 'revoked') {
      setRevoking(null);
      setMessage(t('access.devices.conflict', { name: changedBy }));
      return;
    }
    setRevoking(device);
  }

  function closeEnrol() {
    setEnrolling(false);
    // A refused or lost enrolment may still have added the device.
    void refresh();
  }

  function showEnrolled(placeLabel: string, value: string | null) {
    setEnrolling(false);
    setCredential(value ? { placeLabel, value } : null);
    setMessage(value ? null : t('access.devices.enrol.replayed', { place: placeLabel }));
    void refresh();
  }

  return {
    message,
    setMessage,
    credential,
    setCredential,
    enrolling,
    setEnrolling,
    closeEnrol,
    enrolIntent,
    revoking,
    setRevoking,
    showRevoked,
    showStale,
    showEnrolled,
  };
}
