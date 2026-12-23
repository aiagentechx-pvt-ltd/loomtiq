import type { TextStyle, ViewStyle } from 'react-native';
import type { MobileUi } from '../provider/mobile-ui-provider';

/** The look every typed field of the kit shares. */
export const FIELD_RADIUS = 14;
export const FIELD_BORDER = 2;
export const FIELD_FONT_SIZE = 16;

const DOCK_GAP = 8;
const MODE_GAP = 6;
const MODE_CONTENT_GAP = 2;
const MODE_RADIUS = 12;
const MODE_BORDER = 1.5;
const MODE_FONT_SIZE = 12;
const FIELD_PADDING_LEFT = 14;
const FIELD_PADDING_RIGHT = 6;
const SUBMIT_SIZE = 44;
const SUBMIT_RADIUS = 12;
const SUBMIT_FONT_SIZE = 18;
const DEVICE_FONT_SIZE = 12;
const DEVICE_DOT_SIZE = 8;
const CAMERA_HEIGHT = 200;

export const SCAN_DOCK_CAMERA_HEIGHT = CAMERA_HEIGHT;

export function scanDockStyles({ colours, density }: MobileUi) {
  const lineGap = { flexDirection: 'row', alignItems: 'center', gap: DOCK_GAP } as const;
  return {
    dock: { gap: DOCK_GAP },
    modes: { flexDirection: 'row', gap: MODE_GAP },
    mode: {
      flex: 1,
      minHeight: density.controlHeight,
      gap: MODE_CONTENT_GAP,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: MODE_RADIUS,
      borderWidth: MODE_BORDER,
      borderColor: colours.controlBorder,
      backgroundColor: colours.muted,
    },
    modeOn: { backgroundColor: colours.primary, borderColor: colours.primary },
    modeOff: { backgroundColor: colours.disabledBg, borderColor: colours.disabledBg },
    modeLabel: { fontSize: MODE_FONT_SIZE, fontWeight: '900', color: colours.text },
    modeLabelOn: { color: colours.surface },
    modeLabelOff: { color: colours.disabled },
    inputRow: {
      ...lineGap,
      minHeight: density.controlHeightLG,
      borderRadius: FIELD_RADIUS,
      borderWidth: FIELD_BORDER,
      borderColor: colours.primary,
      backgroundColor: colours.surface,
      paddingLeft: FIELD_PADDING_LEFT,
      paddingRight: FIELD_PADDING_RIGHT,
    },
    field: {
      flex: 1,
      minWidth: 0,
      fontSize: FIELD_FONT_SIZE,
      color: colours.text,
    },
    submit: {
      width: SUBMIT_SIZE,
      height: SUBMIT_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: SUBMIT_RADIUS,
      backgroundColor: colours.primary,
    },
    submitLabel: { fontSize: SUBMIT_FONT_SIZE, fontWeight: '900', color: colours.surface },
    statusRow: { ...lineGap, justifyContent: 'space-between', flexWrap: 'wrap' },
    device: { ...lineGap, flex: 1, gap: MODE_GAP },
    deviceDot: {
      width: DEVICE_DOT_SIZE,
      height: DEVICE_DOT_SIZE,
      borderRadius: DEVICE_DOT_SIZE / 2,
      backgroundColor: colours.positive,
    },
    deviceLabel: { fontSize: DEVICE_FONT_SIZE, fontWeight: '800', color: colours.positive },
    offline: { fontSize: DEVICE_FONT_SIZE, color: colours.secondary },
    offlineOff: { fontSize: DEVICE_FONT_SIZE, color: colours.disabled },
    label: { fontSize: density.fontSize, color: colours.text },
  } satisfies Record<string, ViewStyle | TextStyle>;
}
