import { useState } from 'react';
import { QrCode, ReviewDialog } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The credential of a device just enrolled. It lives in the screen's state only, until the dialog closes. */
export interface ShownCredential {
  placeLabel: string;
  value: string;
}

type CopyState = 'idle' | 'done' | 'failed';

/** Shown once: the code as text and as a QR, a copy action and a warning. Nothing is stored or logged. */
export function DeviceCredentialDialog({
  credential,
  onClose,
}: {
  credential: ShownCredential;
  onClose: () => void;
}) {
  const t = useMessages();
  const [copied, setCopied] = useState<CopyState>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(credential.value);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <ReviewDialog
      open
      title={t('access.devices.enrol.done.title')}
      cancelLabel={t('access.devices.done')}
      confirmLabel={t('access.devices.copy')}
      keepOpenOnOutside
      onCancel={onClose}
      onConfirm={() => void copy()}
    >
      <p>{t('access.devices.enrol.done.body', { place: credential.placeLabel })}</p>
      <div className="lq-secret-panel">
        <h3>{t('access.devices.credential')}</h3>
        <div className="lq-secret">
          <code>{credential.value}</code>
        </div>
        <QrCode value={credential.value} />
        <p role="status" className="lq-section-note">
          {copied === 'done' ? t('access.devices.copied') : null}
          {copied === 'failed' ? t('access.devices.copyFailed') : null}
        </p>
        <p role="alert" className="lq-warning-note">
          {t('access.devices.credentialOnce')}
        </p>
      </div>
    </ReviewDialog>
  );
}
