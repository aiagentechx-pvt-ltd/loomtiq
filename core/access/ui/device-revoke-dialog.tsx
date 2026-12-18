import { useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { ConfirmDialog, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DeviceApi } from './device-api';

export interface DeviceRevokeDialogProps {
  api: DeviceApi;
  /** The device to revoke. Null keeps the dialog closed. */
  device: DeviceData | null;
  /** Names the device in the question: its branch and place. */
  deviceLabel: string;
  onClose: () => void;
  onRevoked: (device: DeviceData) => void;
}

/** Asks before revoking and names the device. A refusal stays in the dialog and changes nothing. */
export function DeviceRevokeDialog({
  api,
  device,
  deviceLabel,
  onClose,
  onRevoked,
}: DeviceRevokeDialogProps) {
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
      if (!result.ok) {
        setError(result.failure.message);
        return;
      }
      intents.finish();
      onRevoked(result.data);
    } catch {
      setError(t('access.devices.error.revoke'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open={device !== null}
      titleKey="access.devices.revokeConfirm.title"
      body={`${deviceLabel}. ${t('access.devices.revokeConfirm.body')}`}
      danger
      confirmKey="access.devices.revoke"
      busy={busy}
      onConfirm={() => {
        if (device) {
          void revoke(device);
        }
      }}
      onCancel={() => {
        setError(null);
        onClose();
      }}
    >
      <p>{t('access.devices.revokeConfirm.final')}</p>
      {error ? <p role="alert">{error}</p> : null}
    </ConfirmDialog>
  );
}
