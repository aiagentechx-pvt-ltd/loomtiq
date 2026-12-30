import { Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const ROW_GAP = 10;
const LABEL_SIZE = 15;
const REASON_SIZE = 13;
const MARK_SIZE = 28;
const MARK_FONT_SIZE = 13;
const CHECKED_MARK = '✓';
const UNCHECKED_MARK = '·';

export interface CheckRowProps {
  labelKey: MessageKey;
  checked: boolean;
  /** Left out for a check the app cannot take yet: say why in `offReasonKey`. */
  onPress?: () => void;
  /** Turns the check off and says why, under it and as its accessibility hint. */
  offReasonKey?: MessageKey;
}

/** One check a person ticks by pressing the whole row; turned off, it is drawn muted with its reason. */
export function CheckRow({ labelKey, checked, onPress, offReasonKey }: CheckRowProps) {
  const { colours, density, t } = useMobileUi();
  const turnedOff = offReasonKey !== undefined;
  const reason = turnedOff ? t(offReasonKey) : undefined;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={t(labelKey)}
      accessibilityState={{ checked, disabled: turnedOff }}
      accessibilityHint={reason}
      disabled={turnedOff}
      onPress={onPress}
      style={{
        minHeight: density.controlHeight,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ROW_GAP,
      }}
    >
      <View
        style={{
          width: MARK_SIZE,
          height: MARK_SIZE,
          borderRadius: MARK_SIZE / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: checked ? colours.positive : colours.disabledBg,
        }}
      >
        <KitText
          style={{
            fontSize: MARK_FONT_SIZE,
            fontWeight: '900',
            color: checked ? colours.chromeTextActive : colours.secondary,
          }}
        >
          {checked ? CHECKED_MARK : UNCHECKED_MARK}
        </KitText>
      </View>
      <View style={{ flexShrink: 1 }}>
        <KitText
          style={{ fontSize: LABEL_SIZE, color: turnedOff ? colours.disabled : colours.text }}
        >
          {t(labelKey)}
        </KitText>
        {turnedOff && (
          <KitText style={{ fontSize: REASON_SIZE, color: colours.secondary }}>{reason}</KitText>
        )}
      </View>
    </Pressable>
  );
}
