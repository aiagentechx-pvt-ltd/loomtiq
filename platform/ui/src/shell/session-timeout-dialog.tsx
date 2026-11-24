import { Button, Modal, theme } from 'antd';
import { useId, useRef } from 'react';
import { useMessages } from '../provider/use-ui';
import './shell.css';

export interface SessionTimeoutDialogProps {
  open: boolean;
  /** Whole seconds until the session locks or ends. */
  secondsLeft: number;
  /** "Stay signed in" is being sent. */
  busy?: boolean;
  /** The last "Stay signed in" did not reach the server. */
  failed?: boolean;
  onStay: () => void;
  onSignOut: () => void;
}

/** Read out once when the dialog opens, and once more when ten seconds are left. */
const LAST_CALL = 10;

function clockText(seconds: number): string {
  const whole = Math.max(seconds, 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The idle warning (WCAG 2.2.1): a way to extend the session before it locks or ends.
 * Escape counts as staying, so a reflex never signs anyone out.
 */
export function SessionTimeoutDialog({
  open,
  secondsLeft,
  busy = false,
  failed = false,
  onStay,
  onSignOut,
}: SessionTimeoutDialogProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const titleId = useId();
  // The spoken time stays as it was until the last call, so a screen reader is not read every tick.
  const spoken = useRef<number | null>(null);
  if (spoken.current === null || (secondsLeft <= LAST_CALL && spoken.current > LAST_CALL)) {
    spoken.current = secondsLeft;
  }
  const last = secondsLeft <= LAST_CALL;
  return (
    <Modal
      open={open}
      title={<span id={titleId}>{t('shell.session.warn.title')}</span>}
      closable={false}
      mask={{ closable: false }}
      onCancel={onStay}
      width={400}
      footer={[
        <Button key="out" onClick={onSignOut} disabled={busy}>
          {t('shell.session.warn.signOut')}
        </Button>,
        <Button key="stay" type="primary" onClick={onStay} loading={busy} disabled={busy} autoFocus>
          {t('shell.session.warn.stay')}
        </Button>,
      ]}
    >
      {/* Theme tokens, not --lq-* variables: the modal is portalled outside the provider. */}
      <p
        className="lq-session-clock"
        style={{ color: last ? token.colorError : token.colorPrimary }}
        aria-hidden="true"
      >
        {clockText(secondsLeft)}
      </p>
      <p>{t('shell.session.warn.lead')}</p>
      <p role="alert" className="lq-frame-sr">
        {t('shell.session.warn.spoken', { seconds: spoken.current })}
      </p>
      {failed ? <p role="status">{t('shell.session.warn.failed')}</p> : null}
    </Modal>
  );
}
