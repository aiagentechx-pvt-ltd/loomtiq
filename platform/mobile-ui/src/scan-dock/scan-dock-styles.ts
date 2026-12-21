import type { TextStyle, ViewStyle } from 'react-native';
import type { MobileUi } from '../provider/mobile-ui-provider';

export function scanDockStyles({ colours, density }: MobileUi) {
  const half = density.spacing / 2;
  return {
    dock: { gap: half },
    row: { flexDirection: 'row', gap: half },
    field: {
      flex: 1,
      height: density.controlHeight,
      fontSize: density.fontSize,
      color: colours.text,
      backgroundColor: colours.surface,
      borderWidth: 1,
      borderColor: colours.controlBorder,
      paddingHorizontal: half,
    },
    keyboardButton: {
      height: density.controlHeight,
      justifyContent: 'center',
      paddingHorizontal: half,
      backgroundColor: colours.primarySoft,
    },
    keyboardLabel: { fontSize: density.fontSize, color: colours.primary },
    label: { fontSize: density.fontSize, color: colours.text },
    hint: { color: colours.secondary },
  } satisfies Record<string, ViewStyle | TextStyle>;
}
