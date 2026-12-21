import { useState } from 'react';
import { QrCode, ReviewDialog } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { ShownSecret } from './badge-pin-hooks';

type CopyState = 'idle' | 'done' | 'failed';

/** Shown once: the credential as text (and as a QR for a badge), a copy action and a warning. */
export function SecretDialog({
  secret,
  personName,
  onClose,
}: {
  secret: ShownSecret;
  personName: string;
  onClose: () => void;
}) {
  const t = useMessages();
  const [copied, setCopied] = useState<CopyState>('idle');
  const isBadge = secret.kind === 'badge';

  async function copy() {
    if (!secret.value) {
      return;
    }
    try {
      await navigator.clipboard.writeText(secret.value);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <ReviewDialog
      open
      title={t(isBadge ? 'access.badges.issued.title' : 'access.pins.issued.title')}
      cancelLabel={t('access.devices.done')}
      confirmLabel={t('access.devices.copy')}
      confirmDisabled={secret.value === null}
      keepOpenOnOutside
      onCancel={onClose}
      onConfirm={() => void copy()}
    >
      <p>{t('access.floor.for', { name: personName })}</p>
      {secret.value === null ? (
        <p role="alert" className="lq-warning-note">
          {t(isBadge ? 'access.badges.replayed' : 'access.pins.replayed')}
        </p>
      ) : (
        <SecretBody secret={secret} value={secret.value} copied={copied} />
      )}
    </ReviewDialog>
  );
}

function SecretBody({
  secret,
  value,
  copied,
}: {
  secret: ShownSecret;
  value: string;
  copied: CopyState;
}) {
  const t = useMessages();
  const clock = useBranchClock();
  const isBadge = secret.kind === 'badge';
  return (
    <div className="lq-secret-panel">
      <div className="lq-secret">
        <code>{value}</code>
      </div>
      {isBadge ? <QrCode value={value} /> : null}
      <p role="status" className="lq-section-note">
        {copied === 'done' ? t('access.devices.copied') : null}
        {copied === 'failed' ? t('access.devices.copyFailed') : null}
      </p>
      <p role="alert" className="lq-warning-note">
        {t(isBadge ? 'access.badges.qrOnce' : 'access.pins.pinOnce')}
      </p>
      {secret.kind === 'pin' ? (
        <>
          <p className="lq-section-note">
            {t('access.pins.expires', { time: clock.formatDateTime(secret.expiresAt) })}
          </p>
          <p className="lq-section-note">{t('access.pins.changeOnFirstUse')}</p>
        </>
      ) : null}
    </div>
  );
}
