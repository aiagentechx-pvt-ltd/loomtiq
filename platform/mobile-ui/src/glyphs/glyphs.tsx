import { View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

// The mockup draws these on a 32px (logo), 24px (key) and 24px (shield) grid; the kit has no SVG
// library, so each is built from plain views at the mockup's rendered size.
const LOGO_SIZE = 40;
const LOGO_SCALE = LOGO_SIZE / 32;
const LOGO_RADIUS = 9 * LOGO_SCALE;
const LOGO_STROKE = 3 * LOGO_SCALE;
const LOGO_HALO = 6.5 * LOGO_SCALE;
const LOGO_ROW_CENTRES = [11.5, 20.5];
const LOGO_COLUMN_CENTRES = [11.5, 20.5];

export function LogoTile() {
  const { colours } = useMobileUi();
  const tile = colours.primaryBorder;
  const thread = colours.chromeBg;
  const start = 7 * LOGO_SCALE;
  const span = 18 * LOGO_SCALE;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: LOGO_SIZE,
        height: LOGO_SIZE,
        borderRadius: LOGO_RADIUS,
        backgroundColor: tile,
      }}
    >
      {LOGO_ROW_CENTRES.map((centre) => (
        <View
          key={`row-${centre}`}
          style={{
            position: 'absolute',
            left: start,
            top: centre * LOGO_SCALE - LOGO_STROKE / 2,
            width: span,
            height: LOGO_STROKE,
            borderRadius: LOGO_STROKE / 2,
            backgroundColor: thread,
          }}
        />
      ))}
      {LOGO_COLUMN_CENTRES.map((centre) => (
        <View
          key={`column-${centre}`}
          style={{
            position: 'absolute',
            left: centre * LOGO_SCALE - LOGO_HALO / 2,
            top: start,
            width: LOGO_HALO,
            height: span,
            borderRadius: LOGO_HALO / 2,
            backgroundColor: tile,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: LOGO_STROKE,
              height: span,
              borderRadius: LOGO_STROKE / 2,
              backgroundColor: thread,
            }}
          />
        </View>
      ))}
    </View>
  );
}

const KEY_SIZE = 22;
const KEY_RING = 8.25;
const KEY_STROKE = 1.65;
const KEY_SHAFT = 11.7;

export function KeyGlyph() {
  const { colours } = useMobileUi();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: KEY_SIZE, height: KEY_SIZE }}
    >
      <View
        style={{
          position: 'absolute',
          left: 1.9,
          bottom: 1.7,
          width: KEY_RING,
          height: KEY_RING,
          borderRadius: KEY_RING / 2,
          borderWidth: KEY_STROKE,
          borderColor: colours.text,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 9.6,
          top: 5.4,
          width: KEY_SHAFT,
          height: KEY_STROKE,
          borderRadius: KEY_STROKE / 2,
          backgroundColor: colours.text,
          transform: [{ rotate: '-45deg' }],
        }}
      />
    </View>
  );
}

const SHIELD_WIDTH = 13;
const SHIELD_HEIGHT = 15;
const SHIELD_STROKE = 1.7;

export function ShieldGlyph() {
  const { colours } = useMobileUi();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: SHIELD_WIDTH,
        height: SHIELD_HEIGHT,
        borderWidth: SHIELD_STROKE,
        borderColor: colours.positive,
        borderTopLeftRadius: 2,
        borderTopRightRadius: 2,
        borderBottomLeftRadius: SHIELD_WIDTH / 2,
        borderBottomRightRadius: SHIELD_WIDTH / 2,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: 6,
          height: 3.5,
          borderLeftWidth: SHIELD_STROKE,
          borderBottomWidth: SHIELD_STROKE,
          borderColor: colours.positive,
          transform: [{ rotate: '-45deg' }],
        }}
      />
    </View>
  );
}

// The mockup draws the NFC mark on a 24px grid shown at 30px: a dot with two pairs of quarter-ring
// arcs (top-left and bottom-right) around it, 2px stroke.
const NFC_SIZE = 30;
const NFC_SCALE = NFC_SIZE / 24;
const NFC_STROKE = 2 * NFC_SCALE;
const NFC_DOT = 3 * NFC_SCALE;
const NFC_ARC_RADII = [7, 4];
// One border side draws the quarter centred on that side; turning the ring back 45deg puts the
// top quarter between nine and twelve o'clock and the bottom one between three and six.
const NFC_ARC_TURN = '-45deg';

export function NfcGlyph() {
  const { colours } = useMobileUi();
  const centre = NFC_SIZE / 2;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: NFC_SIZE, height: NFC_SIZE }}
    >
      <View
        style={{
          position: 'absolute',
          left: centre - NFC_DOT / 2,
          top: centre - NFC_DOT / 2,
          width: NFC_DOT,
          height: NFC_DOT,
          borderRadius: NFC_DOT / 2,
          backgroundColor: colours.primary,
        }}
      />
      {NFC_ARC_RADII.map((radius) => {
        const diameter = radius * 2 * NFC_SCALE;
        const ring = {
          position: 'absolute',
          left: centre - diameter / 2,
          top: centre - diameter / 2,
          width: diameter,
          height: diameter,
          borderRadius: diameter / 2,
          borderWidth: NFC_STROKE,
          borderColor: 'transparent',
        } as const;
        return (
          <View
            key={`arcs-${radius}`}
            style={{
              ...ring,
              borderTopColor: colours.primary,
              borderBottomColor: colours.primary,
              transform: [{ rotate: NFC_ARC_TURN }],
            }}
          />
        );
      })}
    </View>
  );
}
