import { View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

// `AUTH-Floor.dc.html` draws the logo on a 32px grid and the key and shield on a 24px one; the kit has no SVG
// library, so each is built from round-ended lines between the points of the mockup's paths.
type Point = readonly [x: number, y: number];

interface Segment {
  from: Point;
  to: Point;
}

interface LineProps extends Segment {
  stroke: number;
  color: string;
  /** Pixels per grid unit. */
  scale: number;
}

/** A straight line with round ends. The ends reach half a stroke past the points, as in the mockup. */
function Line({ from, to, stroke, color, scale }: LineProps) {
  const [fromX, fromY] = from;
  const [toX, toY] = to;
  const length = Math.hypot(toX - fromX, toY - fromY) + stroke;
  return (
    <View
      style={{
        position: 'absolute',
        width: length * scale,
        height: stroke * scale,
        borderRadius: (stroke * scale) / 2,
        backgroundColor: color,
        // Moved by a transform: layout would round each position to a whole pixel and break the joins.
        transform: [
          { translateX: ((fromX + toX - length) / 2) * scale },
          { translateY: ((fromY + toY - stroke) / 2) * scale },
          { rotate: `${Math.atan2(toY - fromY, toX - fromX)}rad` },
        ],
      }}
    />
  );
}

const LOGO_SIZE = 40;
const LOGO_SCALE = LOGO_SIZE / 32;
const LOGO_RADIUS = 9;
const THREAD_STROKE = 3;
const HALO_STROKE = 6.5;

interface LogoLine extends Segment {
  /** A halo is a wide line in the tile's colour: it cuts the thread that passes below. */
  halo?: boolean;
}

/** In drawing order: a later line passes over the earlier ones, which weaves the threads. */
const LOGO_LINES: readonly LogoLine[] = [
  { from: [7, 11.5], to: [25, 11.5] },
  { from: [7, 20.5], to: [25, 20.5] },
  { from: [11.5, 7], to: [11.5, 25], halo: true },
  { from: [20.5, 7], to: [20.5, 25], halo: true },
  { from: [11.5, 7], to: [11.5, 25] },
  { from: [20.5, 7], to: [20.5, 25] },
  { from: [17.5, 11.5], to: [23.5, 11.5], halo: true },
  { from: [8.5, 20.5], to: [14.5, 20.5], halo: true },
  { from: [17, 11.5], to: [25, 11.5] },
  { from: [7, 20.5], to: [15, 20.5] },
];

export function LogoTile() {
  const { colours } = useMobileUi();
  const tile = colours.primaryBorder;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: LOGO_SIZE,
        height: LOGO_SIZE,
        borderRadius: LOGO_RADIUS * LOGO_SCALE,
        backgroundColor: tile,
      }}
    >
      {LOGO_LINES.map(({ from, to, halo = false }) => (
        <Line
          key={`${from.join()}-${to.join()}-${halo}`}
          from={from}
          to={to}
          stroke={halo ? HALO_STROKE : THREAD_STROKE}
          color={halo ? tile : colours.chromeBg}
          scale={LOGO_SCALE}
        />
      ))}
    </View>
  );
}

const ICON_GRID = 24;

const KEY_SIZE = 22;
const KEY_SCALE = KEY_SIZE / ICON_GRID;
const KEY_STROKE = 1.8;
// An SVG stroke straddles its radius; a View's border lies inside its box, so half the stroke is added.
const KEY_RING = { centreX: 8, centreY: 14, outerRadius: 4.5 + KEY_STROKE / 2 };
/** The shaft and the two teeth. */
const KEY_LINES: readonly Segment[] = [
  { from: [11.2, 10.8], to: [19.5, 2.5] },
  { from: [16.5, 5.5], to: [19, 8] },
  { from: [14, 8], to: [16, 10] },
];

export function KeyGlyph() {
  const { colours } = useMobileUi();
  const ringSize = KEY_RING.outerRadius * 2 * KEY_SCALE;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: KEY_SIZE, height: KEY_SIZE }}
    >
      <View
        style={{
          position: 'absolute',
          left: (KEY_RING.centreX - KEY_RING.outerRadius) * KEY_SCALE,
          top: (KEY_RING.centreY - KEY_RING.outerRadius) * KEY_SCALE,
          width: ringSize,
          height: ringSize,
          borderRadius: ringSize / 2,
          borderWidth: KEY_STROKE * KEY_SCALE,
          borderColor: colours.text,
        }}
      />
      {KEY_LINES.map(({ from, to }) => (
        <Line
          key={from.join()}
          from={from}
          to={to}
          stroke={KEY_STROKE}
          color={colours.text}
          scale={KEY_SCALE}
        />
      ))}
    </View>
  );
}

const SHIELD_SIZE = 16;
const SHIELD_SCALE = SHIELD_SIZE / ICON_GRID;
const SHIELD_STROKE = 2;
/** Round the shield from its top, three short lines for each curved lower side; then the tick. */
const SHIELD_LINES: readonly Segment[] = [
  { from: [12, 3], to: [4.5, 6] },
  { from: [4.5, 6], to: [4.5, 11.5] },
  { from: [4.5, 11.5], to: [5.5, 15.7] },
  { from: [5.5, 15.7], to: [8.1, 19] },
  { from: [8.1, 19], to: [12, 21] },
  { from: [12, 21], to: [15.9, 19] },
  { from: [15.9, 19], to: [18.5, 15.7] },
  { from: [18.5, 15.7], to: [19.5, 11.5] },
  { from: [19.5, 11.5], to: [19.5, 6] },
  { from: [19.5, 6], to: [12, 3] },
  { from: [8.8, 12], to: [11, 14.2] },
  { from: [11, 14.2], to: [15.2, 10] },
];

export function ShieldGlyph() {
  const { colours } = useMobileUi();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: SHIELD_SIZE, height: SHIELD_SIZE }}
    >
      {SHIELD_LINES.map(({ from, to }) => (
        <Line
          key={from.join()}
          from={from}
          to={to}
          stroke={SHIELD_STROKE}
          color={colours.positive}
          scale={SHIELD_SCALE}
        />
      ))}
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
