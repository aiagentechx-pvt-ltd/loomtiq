import { Pressable } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { KeyGlyph } from '../glyphs/glyphs';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

const ACTION_RADIUS = 14;
const ACTION_GAP = 10;
const ACTION_BORDER = 1.5;
const ACTION_FONT_SIZE = 16;
const ACTION_TEXT_PADDING = 8;

export interface OutlinedActionProps {
  labelKey: MessageKey;
  onPress: () => void;
}

/** A full-width outlined button with the key glyph, for typing an employee ID by hand. */
export function OutlinedAction({ labelKey, onPress }: OutlinedActionProps) {
  const { colours, density, t } = useMobileUi();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        minHeight: density.controlHeightLG,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ACTION_GAP,
        paddingHorizontal: 14,
        borderRadius: ACTION_RADIUS,
        borderWidth: ACTION_BORDER,
        borderColor: colours.controlBorder,
        backgroundColor: colours.surface,
      }}
    >
      <KeyGlyph />
      {/* Long labels (Sinhala, Tamil) wrap inside the button instead of running past its edge. */}
      <KitText
        style={{
          flexShrink: 1,
          paddingVertical: ACTION_TEXT_PADDING,
          textAlign: 'center',
          fontSize: ACTION_FONT_SIZE,
          fontWeight: '900',
          color: colours.text,
        }}
      >
        {t(labelKey)}
      </KitText>
    </Pressable>
  );
}
