import type { MessageKey } from '@loomtiq/i18n';
import { FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';

/** Says that the send was saved, in place of its button, until the register shows it too. */
export function RecordedCard({
  messageKey,
  readAgain,
}: {
  messageKey: MessageKey;
  readAgain: () => void;
}) {
  return (
    <FieldCard tone="ok">
      <MessageText messageKey={messageKey} />
      <FieldButton labelKey="floor.receive.refresh" onPress={readAgain} />
    </FieldCard>
  );
}
