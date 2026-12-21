import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { MessageText } from '../message-text/message-text';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { Viewfinder } from '../viewfinder/viewfinder';

const CARD_GAP = 10;
const VIEW_HEIGHT = 150;
const REASON_FONT_SIZE = 13;

export interface ViewfinderCardProps {
  /** The camera, which fills the view behind the frame and the line. */
  children?: ReactNode;
  /** Turns the card off and says why, under it and as its accessibility hint; the line holds still. */
  offReasonKey?: MessageKey;
}

/** The "Scan your ID badge" card: title, a viewfinder, and a hint; turned off, it shows why. */
export function ViewfinderCard({ children, offReasonKey }: ViewfinderCardProps) {
  const { colours, t } = useMobileUi();
  const turnedOff = offReasonKey !== undefined;
  return (
    <View
      testID="viewfinder-card"
      accessible={turnedOff}
      accessibilityState={{ disabled: turnedOff }}
      accessibilityHint={turnedOff ? t(offReasonKey) : undefined}
      style={{ gap: CARD_GAP }}
    >
      <MessageText messageKey="floor.signIn.scanTitle" variant="title" />
      <Viewfinder height={VIEW_HEIGHT} still={turnedOff}>
        {children}
      </Viewfinder>
      <MessageText messageKey="floor.signIn.scanHint" variant="support" />
      {turnedOff && (
        <KitText
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ fontSize: REASON_FONT_SIZE, color: colours.secondary }}
        >
          {t(offReasonKey)}
        </KitText>
      )}
    </View>
  );
}
