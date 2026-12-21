import { Pressable, View } from 'react-native';
import { NfcGlyph } from '../glyphs/glyphs';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const ROW_RADIUS = 16;
const ROW_GAP = 12;
const ROW_PADDING_VERTICAL = 12;
const ROW_PADDING_HORIZONTAL = 14;
const TITLE_SIZE = 15;
const HINT_SIZE = 12;

export interface TapCardRowProps {
  onPress: () => void;
}

/** The "Or tap your ID card" row on the sign-in screen: the NFC mark, a title and a hint. */
export function TapCardRow({ onPress }: TapCardRowProps) {
  const { colours, density, t } = useMobileUi();
  return (
    <Pressable
      accessibilityRole="button"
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
        borderColor: colours.border,
        backgroundColor: colours.surface,
      }}
    >
      <NfcGlyph />
      <View style={{ flexShrink: 1 }}>
        <KitText style={{ fontSize: TITLE_SIZE, fontWeight: '900', color: colours.text }}>
          {t('floor.nfc.title')}
        </KitText>
        <KitText style={{ fontSize: HINT_SIZE, color: colours.secondary }}>
          {t('floor.nfc.hint')}
        </KitText>
      </View>
    </Pressable>
  );
}
