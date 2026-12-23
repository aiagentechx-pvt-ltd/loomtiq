import { Pressable, Text, View } from 'react-native';
import type { AvailableLocale } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { fontFamilyFor } from '../provider/font-family';

const CHIP_HEIGHT = 44;
const CHIP_RADIUS = 12;
const CHIP_GAP = 6;
const CHIP_FONT_SIZE = 13;
const CHIP_BORDER = 1.5;
const CHIP_PADDING = 2;

export interface LanguageRowProps {
  /** One chip per language that has a catalogue. */
  locales: readonly AvailableLocale[];
  selectedCode: string;
  /** Called with the code of the chip a person presses. */
  onSelect: (code: string) => void;
}

/** A row of equal-width language chips; pressing one picks that language. Each name is drawn in its own script's font. */
export function LanguageRow({ locales, selectedCode, onSelect }: LanguageRowProps) {
  const { colours, t } = useMobileUi();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('floor.language.label')}
      style={{ flexDirection: 'row', gap: CHIP_GAP }}
    >
      {locales.map(({ code, nativeName }) => {
        const selected = code === selectedCode;
        return (
          <Pressable
            key={code}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onSelect(code)}
            style={{
              flex: 1,
              minHeight: CHIP_HEIGHT,
              paddingHorizontal: CHIP_PADDING,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: CHIP_RADIUS,
              borderWidth: CHIP_BORDER,
              borderColor: selected ? colours.primary : colours.border,
              backgroundColor: selected ? colours.primary : colours.surface,
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontSize: CHIP_FONT_SIZE,
                fontFamily: fontFamilyFor(code, '800'),
                color: selected ? colours.chromeTextActive : colours.text,
              }}
            >
              {nativeName}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
