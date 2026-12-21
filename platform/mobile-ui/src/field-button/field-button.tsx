import { Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

export type FieldButtonTone = 'primary' | 'plain';

export interface FieldButtonProps {
  labelKey: MessageKey;
  onPress: () => void;
  tone?: FieldButtonTone;
  /** Turns the button off and says why, under it and as its accessibility hint. */
  offReasonKey?: MessageKey;
}

const BUTTON_RADIUS = 14;
const BUTTON_BORDER = 1.5;
const BUTTON_PADDING_INLINE = 14;
const BUTTON_FONT_SIZE = 16;
const BUTTON_TEXT_PADDING = 8;
const REASON_FONT_SIZE = 13;
const REASON_GAP = 6;
const ON_PRIMARY_TEXT = '#FFFFFF';

/** The mockups' 56px button, primary or plain; turned off, it is drawn muted with its reason. */
export function FieldButton({ labelKey, onPress, tone = 'plain', offReasonKey }: FieldButtonProps) {
  const { colours, density, t } = useMobileUi();
  const turnedOff = offReasonKey !== undefined;
  const primary = tone === 'primary';
  const fill = primary ? colours.primary : colours.surface;
  const border = primary ? colours.primary : colours.controlBorder;
  const text = primary ? ON_PRIMARY_TEXT : colours.text;

  return (
    <View style={{ gap: REASON_GAP }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: turnedOff }}
        accessibilityHint={turnedOff ? t(offReasonKey) : undefined}
        disabled={turnedOff}
        onPress={onPress}
        style={{
          minHeight: density.controlHeightLG,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: BUTTON_PADDING_INLINE,
          borderRadius: BUTTON_RADIUS,
          borderWidth: BUTTON_BORDER,
          borderColor: turnedOff ? colours.disabledBg : border,
          backgroundColor: turnedOff ? colours.disabledBg : fill,
        }}
      >
        <KitText
          style={{
            paddingVertical: BUTTON_TEXT_PADDING,
            textAlign: 'center',
            fontSize: BUTTON_FONT_SIZE,
            fontWeight: '900',
            color: turnedOff ? colours.disabled : text,
          }}
        >
          {t(labelKey)}
        </KitText>
      </Pressable>
      {turnedOff && (
        <KitText style={{ fontSize: REASON_FONT_SIZE, color: colours.secondary }}>
          {t(offReasonKey)}
        </KitText>
      )}
    </View>
  );
}
