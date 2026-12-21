import { Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { NfcGlyph } from '../glyphs/glyphs';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const ROW_RADIUS = 16;
const ROW_GAP = 12;
const ROW_PADDING_VERTICAL = 12;
const ROW_PADDING_HORIZONTAL = 14;
const TITLE_SIZE = 15;
const HINT_SIZE = 12;
const REASON_FONT_SIZE = 13;
const REASON_GAP = 6;
/** A row with no action and no reason of its own still says why it is off. */
const NO_ACTION_REASON: MessageKey = 'floor.off.notBuilt';

export interface TapCardRowProps {
  onPress?: () => void;
  /** Turns the row off and says why, under it and as its accessibility hint. */
  offReasonKey?: MessageKey;
}

/** The "Or tap your ID card" row on the sign-in screen: the NFC mark, a title and a hint; turned off, it shows why. */
export function TapCardRow({ onPress, offReasonKey }: TapCardRowProps) {
  const { colours, density, t } = useMobileUi();
  const reasonKey = offReasonKey ?? (onPress === undefined ? NO_ACTION_REASON : undefined);
  const turnedOff = reasonKey !== undefined;
  return (
    <View style={{ gap: REASON_GAP }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: turnedOff }}
        accessibilityHint={turnedOff ? t(reasonKey) : undefined}
        disabled={turnedOff}
        onPress={onPress}
        style={{
          minHeight: density.controlHeightLG,
          flexDirection: 'row',
          alignItems: 'center',
          gap: ROW_GAP,
          paddingVertical: ROW_PADDING_VERTICAL,
          paddingHorizontal: ROW_PADDING_HORIZONTAL,
          borderRadius: ROW_RADIUS,
          borderWidth: 1,
          borderColor: turnedOff ? colours.disabledBg : colours.border,
          backgroundColor: turnedOff ? colours.disabledBg : colours.surface,
        }}
      >
        <NfcGlyph />
        <View style={{ flexShrink: 1 }}>
          <KitText
            style={{
              fontSize: TITLE_SIZE,
              fontWeight: '900',
              color: turnedOff ? colours.disabled : colours.text,
            }}
          >
            {t('floor.nfc.title')}
          </KitText>
          <KitText
            style={{ fontSize: HINT_SIZE, color: turnedOff ? colours.disabled : colours.secondary }}
          >
            {t('floor.nfc.hint')}
          </KitText>
        </View>
      </Pressable>
      {turnedOff && (
        <KitText
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ fontSize: REASON_FONT_SIZE, color: colours.secondary }}
        >
          {t(reasonKey)}
        </KitText>
      )}
    </View>
  );
}
