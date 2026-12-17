import type { TextStyle, ViewStyle } from 'react-native';
import type { MobileUi } from '../provider/mobile-ui-provider';

const KEY_RADIUS = 14;
const DOT_SIZE = 16;
const DOT_BORDER = 2;

export function pinPadStyles({ colours, density }: MobileUi) {
  const half = density.spacing / 2;
  return {
    pad: { gap: density.spacing },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: half },
    dot: {
      width: DOT_SIZE,
      height: DOT_SIZE,
      borderRadius: DOT_SIZE / 2,
      borderWidth: DOT_BORDER,
      borderColor: colours.primary,
    },
    dotFilled: { backgroundColor: colours.primary },
    error: { textAlign: 'center', fontSize: density.fontSize, color: colours.negative },
    keyRow: { flexDirection: 'row', gap: half },
    key: {
      flex: 1,
      minHeight: density.controlHeightLG,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: KEY_RADIUS,
      borderWidth: 1,
      borderColor: colours.controlBorder,
      backgroundColor: colours.surface,
    },
    keyDisabled: { backgroundColor: colours.disabledBg },
    keyGap: { flex: 1 },
    keyLabel: { fontSize: density.fontSize, fontWeight: '900', color: colours.text },
    keyLabelDisabled: { color: colours.disabled },
  } satisfies Record<string, ViewStyle | TextStyle>;
}
