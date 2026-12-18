import { useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { ConfirmDialog, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DeviceApi } from './device-api';
import { staleDeviceOf } from './device-model';
import { presentFailure } from './failure';

export interface DeviceRevokeDialogProps {
  api: DeviceApi;
  /** The device to revoke. Null keeps the dialog closed. */
  device: DeviceData | null;
  /** Names the device in the question: its branch and place. */
  deviceLabel: string;
  onClose: () => void;
  onRevoked: (device: DeviceData) => void;
  /** Someone else changed the device first: it as the server holds it now, and who changed it. */
  onStale: (device: DeviceData, changedBy: string) => void;
  /** Runs once the dialog has closed, to put focus back where the person was working. */
  afterClose: () => void;
}

/** Sends the revoke. The command id follows the device and its version, so a retry reuses it and a newer version gets a new one. */
function useRevoke(
  api: DeviceApi,
  { onRevoked, onStale }: Pick<DeviceRevokeDialogProps, 'onRevoked' | 'onStale'>,
) {
  const t = useMessages();
  const intents = useIntentCommandId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function revoke(target: DeviceData) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.revokeDevice(target.id, {
        commandId: intents.commandIdFor(`revoke:${target.id}:${target.version}`),
        version: target.version,
      });
      if (result.ok) {
        intents.finish();
        onRevoked(result.data);
        return;
      }
      const stale = staleDeviceOf(result.failure, target.id);
      if (!stale) {
        setError(presentFailure(result.failure, []).message);
        return;
      }
      // A device already revoked closes the dialog, so its message belongs to the screen.
      setError(
        stale.device.state === 'active'
          ? t('access.devices.conflict', { name: stale.changedBy })
          : null,
      );
      onStale(stale.device, stale.changedBy);
    } catch {
      setError(t('access.devices.error.revoke'));
    } finally {
      setBusy(false);
    }
  }

  return { error, clearError: () => setError(null), busy, revoke };
}

/** Asks before revoking and names the device. A refusal stays in the dialog and changes nothing. */
export function DeviceRevokeDialog({
  api,
  device,
  deviceLabel,
  onClose,
  onRevoked,
  onStale,
  afterClose,
}: DeviceRevokeDialogProps) {
  const t = useMessages();
  const request = useRevoke(api, { onRevoked, onStale });

  return (
    <ConfirmDialog
      open={device !== null}
      titleKey="access.devices.revokeConfirm.title"
      body={t('access.devices.revokeConfirm.body', { device: deviceLabel })}
      danger
      confirmKey="access.devices.revoke"
      busy={request.busy}
      afterClose={afterClose}
      onConfirm={() => {
        if (device) {
          void request.revoke(device);
        }
      }}
      onCancel={() => {
        request.clearError();
        onClose();
      }}
    >
      <p>{t('access.devices.revokeConfirm.final')}</p>
      {request.error ? <p role="alert">{request.error}</p> : null}
    </ConfirmDialog>
  );
}
