import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { EyebrowHeading } from '../eyebrow-heading/eyebrow-heading';

const CARD_RADIUS = 16;
const CARD_PADDING = 14;
const CARD_GAP = 10;

export interface LauncherCardProps {
  children: ReactNode;
}

/** The launcher's "SIGN IN" card: a small capitalised heading over whatever signs a person in. */
export function LauncherCard({ children }: LauncherCardProps) {
  const { colours } = useMobileUi();
  return (
    <View
      style={{
        gap: CARD_GAP,
        padding: CARD_PADDING,
        borderRadius: CARD_RADIUS,
        borderWidth: 1,
        borderColor: colours.border,
        backgroundColor: colours.surface,
      }}
    >
      <EyebrowHeading messageKey="floor.signIn.eyebrow" />
      {children}
    </View>
  );
}
