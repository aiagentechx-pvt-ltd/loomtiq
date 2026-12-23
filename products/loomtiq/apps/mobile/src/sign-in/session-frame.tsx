import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SignOutReason } from './idle-timer';
import { SessionActivityProvider } from './session-activity';
import { SignOutWarning } from './sign-out-warning';

const styles = StyleSheet.create({ touchCapture: { flex: 1 } });

export interface SessionFrameProps {
  /** Restarts the idle time. */
  touch: () => void;
  /** Set while a sign-out is near. */
  warning: SignOutReason | undefined;
  children: ReactNode;
}

/** Around every screen: it sees each touch before the screen does, and shows the sign-out warning. */
export function SessionFrame({ touch, warning, children }: SessionFrameProps) {
  return (
    <View
      style={styles.touchCapture}
      testID="idle-touch-capture"
      onStartShouldSetResponderCapture={() => {
        touch();
        return false;
      }}
    >
      <SessionActivityProvider value={touch}>{children}</SessionActivityProvider>
      {warning !== undefined && <SignOutWarning reason={warning} onStay={touch} />}
    </View>
  );
}
