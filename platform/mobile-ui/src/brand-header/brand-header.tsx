import { View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { LogoTile } from '../glyphs/glyphs';

const HEADER_GAP = 12;
const TITLE_SIZE = 18;
const SUBTITLE_SIZE = 12;

export interface BrandHeaderProps {
  unitCode: string;
  gateName: string;
}

/** The launcher's dark header: logo tile, the product name, then where this device stands. */
export function BrandHeader({ unitCode, gateName }: BrandHeaderProps) {
  const { colours, chrome, t } = useMobileUi();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: HEADER_GAP,
        paddingTop: 10,
        paddingBottom: 14,
        paddingHorizontal: 16,
        backgroundColor: chrome.bg,
      }}
    >
      <LogoTile />
      <View style={{ flex: 1 }}>
        <KitText
          accessibilityRole="header"
          style={{
            fontSize: TITLE_SIZE,
            fontWeight: '900',
            lineHeight: TITLE_SIZE * 1.2,
            color: colours.chromeTextActive,
          }}
        >
          {t('floor.brand')}
        </KitText>
        <KitText style={{ marginTop: 2, fontSize: SUBTITLE_SIZE, color: chrome.text }}>
          {t('floor.header.subtitle', { unit: unitCode, gate: gateName })}
        </KitText>
      </View>
    </View>
  );
}
