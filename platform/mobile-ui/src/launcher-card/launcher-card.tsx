import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

const CARD_RADIUS = 16;
const CARD_PADDING = 14;
const CARD_GAP = 10;
const EYEBROW_SIZE = 11;
const EYEBROW_SPACING = 0.77;

export interface LauncherCardProps {
  children: ReactNode;
}

/** The launcher's "SIGN IN" card: a small capitalised heading over whatever signs a person in. */
export function LauncherCard({ children }: LauncherCardProps) {
  const { colours, t } = useMobileUi();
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
      <Text
        style={{
          fontSize: EYEBROW_SIZE,
          fontWeight: '900',
          letterSpacing: EYEBROW_SPACING,
          textTransform: 'uppercase',
          color: colours.secondary,
        }}
      >
        {t('floor.signIn.eyebrow')}
      </Text>
      {children}
    </View>
  );
}
