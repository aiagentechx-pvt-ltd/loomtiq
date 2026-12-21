import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { CaptureMode } from './scan-dock-modes';

// The mockup draws each glyph on a 24px grid with a 2px stroke; the kit has no SVG library, so
// each is built from plain views, scaled from that grid to the size the mockup shows it at.
const GRID = 24;
const STROKE = 2;
const BARCODE_BAR_LEFTS = [3, 6, 9, 13, 15, 19];
const BARCODE_TOP = 6;
const BARCODE_HEIGHT = 12;
// One border side draws the quarter centred on that side; turning the ring back 45deg puts the
// top quarter between nine and twelve o'clock and the bottom one between three and six.
const RFID_ARC_TURN = '-45deg';
const RFID_ARC_RADII = [7, 4];
const RFID_DOT_RADIUS = 1.5;
const TYPE_KEY_LEFTS = [6, 10, 14];

interface GlyphProps {
  /** The glyph's side in px. */
  size: number;
  color: string;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Frame {
  unit: number;
  stroke: number;
  place: (box: Box) => object;
}

function GlyphFrame({ size, children }: { size: number; children: (frame: Frame) => ReactNode }) {
  const unit = size / GRID;
  const place = ({ left, top, width, height }: Box) => ({
    position: 'absolute' as const,
    left: left * unit,
    top: top * unit,
    width: width * unit,
    height: height * unit,
  });
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      {children({ unit, stroke: STROKE * unit, place })}
    </View>
  );
}

/** Vertical bars: the Scanner mode, and the mark at the left of the scan field. */
export function BarcodeGlyph({ size, color }: GlyphProps) {
  return (
    <GlyphFrame size={size}>
      {({ stroke, place }) =>
        BARCODE_BAR_LEFTS.map((left) => (
          <View
            key={left}
            style={[
              place({ left, top: BARCODE_TOP, width: STROKE, height: BARCODE_HEIGHT }),
              { borderRadius: stroke / 2, backgroundColor: color },
            ]}
          />
        ))
      }
    </GlyphFrame>
  );
}

/** A camera body with its lens. */
function CameraGlyph({ size, color }: GlyphProps) {
  return (
    <GlyphFrame size={size}>
      {({ unit, stroke, place }) => (
        <>
          <View
            style={[
              place({ left: 8, top: 4, width: 8, height: 4 }),
              {
                borderTopWidth: stroke,
                borderLeftWidth: stroke,
                borderRightWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: 2 * unit,
                borderTopRightRadius: 2 * unit,
              },
            ]}
          />
          <View
            style={[
              place({ left: 3, top: 7, width: 18, height: 12 }),
              { borderWidth: stroke, borderColor: color, borderRadius: 2 * unit },
            ]}
          />
          <View
            style={[
              place({ left: 8.5, top: 10, width: 7, height: 7 }),
              { borderWidth: stroke, borderColor: color, borderRadius: 3.5 * unit },
            ]}
          />
        </>
      )}
    </GlyphFrame>
  );
}

/** A keyboard: the Type mode. */
function KeyboardGlyph({ size, color }: GlyphProps) {
  return (
    <GlyphFrame size={size}>
      {({ unit, stroke, place }) => (
        <>
          <View
            style={[
              place({ left: 2, top: 6, width: 20, height: 12 }),
              { borderWidth: stroke, borderColor: color, borderRadius: 2 * unit },
            ]}
          />
          {TYPE_KEY_LEFTS.map((left) => (
            <View
              key={left}
              style={[
                place({ left, top: 10, width: 1.5, height: 1.5 }),
                { backgroundColor: color },
              ]}
            />
          ))}
          <View
            style={[place({ left: 8, top: 14, width: 8, height: 1.5 }), { backgroundColor: color }]}
          />
        </>
      )}
    </GlyphFrame>
  );
}

/** A dot with two pairs of arcs around it: the RFID mode. */
function RfidGlyph({ size, color }: GlyphProps) {
  return (
    <GlyphFrame size={size}>
      {({ stroke, place }) => (
        <>
          <View
            style={[
              place({
                left: 12 - RFID_DOT_RADIUS,
                top: 12 - RFID_DOT_RADIUS,
                width: RFID_DOT_RADIUS * 2,
                height: RFID_DOT_RADIUS * 2,
              }),
              { borderRadius: size, backgroundColor: color },
            ]}
          />
          {RFID_ARC_RADII.map((radius) => (
            <View
              key={radius}
              style={[
                place({
                  left: 12 - radius,
                  top: 12 - radius,
                  width: radius * 2,
                  height: radius * 2,
                }),
                {
                  borderRadius: size,
                  borderWidth: stroke,
                  borderColor: 'transparent',
                  borderTopColor: color,
                  borderBottomColor: color,
                  transform: [{ rotate: RFID_ARC_TURN }],
                },
              ]}
            />
          ))}
        </>
      )}
    </GlyphFrame>
  );
}

const MODE_GLYPH: Record<CaptureMode, (props: GlyphProps) => ReactNode> = {
  camera: CameraGlyph,
  scanner: BarcodeGlyph,
  type: KeyboardGlyph,
  rfid: RfidGlyph,
};

/** The glyph the mockup draws above a mode's label. */
export function ModeGlyph({ mode, ...props }: GlyphProps & { mode: CaptureMode }) {
  return MODE_GLYPH[mode](props);
}
