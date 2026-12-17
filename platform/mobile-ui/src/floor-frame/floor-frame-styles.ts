import type { ViewStyle } from 'react-native';
import type { MobileUi } from '../provider/mobile-ui-provider';

const STATUS_STRIP_HEIGHT = 28;
export const STATUS_STRIP_FONT_SIZE = 12;

export function floorFrameStyles({ colours, density }: MobileUi, systemBarHeight: number) {
  const bar: ViewStyle = { justifyContent: 'center', paddingHorizontal: density.spacing };
  return {
    root: { flex: 1, backgroundColor: colours.chromeBg },
    page: { flex: 1, paddingTop: systemBarHeight, backgroundColor: colours.canvas },
    statusStrip: { ...bar, height: STATUS_STRIP_HEIGHT, backgroundColor: colours.chromeBg },
    appBar: { ...bar, minHeight: density.headerHeight, backgroundColor: colours.primary },
    content: { padding: density.spacing, gap: density.spacing },
    actionBar: {
      flexDirection: 'row',
      gap: density.spacing,
      padding: density.spacing,
      backgroundColor: colours.surface,
      borderTopWidth: 1,
      borderTopColor: colours.border,
    },
    action: {
      flex: 1,
      height: density.controlHeightLG,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colours.primary,
    },
  } satisfies Record<string, ViewStyle>;
}
