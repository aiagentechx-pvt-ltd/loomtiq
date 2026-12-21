import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { MessageText } from '../message-text/message-text';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { Viewfinder } from '../viewfinder/viewfinder';

const CARD_GAP = 10;
const TITLE_FONT_SCALE = 1.33;
const VIEW_HEIGHT = 150;
const REASON_FONT_SIZE = 13;

export interface ViewfinderCardProps {
  /** The camera, which fills the view behind the frame and the line; not drawn while the card is off. */
  children?: ReactNode;
  /** Turns the card off and says why, under it and as its accessibility hint; the line holds still. */
  offReasonKey?: MessageKey;
}

/** The "Scan your ID badge" card: title, a viewfinder, and a hint; turned off, it is drawn muted with its reason. */
export function ViewfinderCard({ children, offReasonKey }: ViewfinderCardProps) {
  const { colours, density, t } = useMobileUi();
  const turnedOff = offReasonKey !== undefined;
  return (
    <View style={{ gap: CARD_GAP }}>
      <View
        testID="viewfinder-card"
        accessible={turnedOff}
        accessibilityLabel={turnedOff ? t('floor.signIn.scanTitle') : undefined}
        accessibilityState={{ disabled: turnedOff }}
        accessibilityHint={turnedOff ? t(offReasonKey) : undefined}
        style={{ gap: CARD_GAP }}
      >
        {turnedOff ? (
          <KitText
            accessibilityRole="header"
            style={{
              fontSize: Math.round(density.fontSize * TITLE_FONT_SCALE),
              fontWeight: '900',
              color: colours.disabled,
            }}
          >
            {t('floor.signIn.scanTitle')}
          </KitText>
        ) : (
          <MessageText messageKey="floor.signIn.scanTitle" variant="title" />
        )}
        <Viewfinder height={VIEW_HEIGHT} still={turnedOff}>
          {turnedOff ? null : children}
        </Viewfinder>
        <MessageText messageKey="floor.signIn.scanHint" variant="support" />
      </View>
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
