import { StyleSheet, View } from 'react-native';
import { FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { useAnnouncement } from '../language/use-announcement';
import type { SignOutReason } from './idle-timer';

const styles = StyleSheet.create({ card: { padding: 12 } });

export interface SignOutWarningProps {
  reason: SignOutReason;
  onStay: () => void;
}

/** Under the screen, not over it: work goes on. Any touch keeps an idle person signed in; the button is for a screen reader. */
export function SignOutWarning({ reason, onStay }: SignOutWarningProps) {
  const messageKey = reason === 'idle' ? 'floor.idle.warning' : 'floor.idle.warningAbsolute';
  useAnnouncement(messageKey);
  return (
    <View style={styles.card}>
      <FieldCard tone="warning">
        <MessageText messageKey={messageKey} />
        {reason === 'idle' && <FieldButton labelKey="floor.idle.stay" onPress={onStay} />}
      </FieldCard>
    </View>
  );
}
