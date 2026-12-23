import type { MessageKey } from '@loomtiq/i18n';
import { FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { useAnnouncement } from '../language/use-announcement';
import type { SignOutReason } from './idle-timer';

const WARNING_TEXT: Record<SignOutReason, MessageKey> = {
  idle: 'floor.idle.warning',
  absolute: 'floor.idle.warningAbsolute',
};

export interface SignOutWarningProps {
  reason: SignOutReason;
  onStay: () => void;
}

/** Under the screen, not over it: work goes on. Any touch keeps an idle person signed in; the button is for a screen reader. */
export function SignOutWarning({ reason, onStay }: SignOutWarningProps) {
  const messageKey = WARNING_TEXT[reason];
  useAnnouncement(messageKey);
  return (
    <FieldCard tone="warning">
      <MessageText messageKey={messageKey} />
      {reason === 'idle' && <FieldButton labelKey="floor.idle.stay" onPress={onStay} />}
    </FieldCard>
  );
}
