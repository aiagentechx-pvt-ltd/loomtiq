import type { TextStyle, ViewStyle } from 'react-native';
import type { MobileUi } from '../provider/mobile-ui-provider';

const STATUS_STRIP_HEIGHT = 28;
const ICON_BUTTON_SIZE = 44;
const ICON_BUTTON_RADIUS = 12;
const HEADER_GAP = 12;
export const STATUS_STRIP_FONT_SIZE = 11;
export const TITLE_FONT_SIZE = 18;
export const SUBTITLE_FONT_SIZE = 12;

export function floorFrameStyles({ colours, chrome, density }: MobileUi, systemBarHeight: number) {
  const bar: ViewStyle = { paddingHorizontal: density.spacing };
  return {
    root: { flex: 1, backgroundColor: colours.chromeBg },
    page: { flex: 1, paddingTop: systemBarHeight, backgroundColor: colours.canvas },
    statusStrip: {
      ...bar,
      height: STATUS_STRIP_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colours.chromeBg,
    },
    appBar: {
      ...bar,
      minHeight: density.headerHeight,
      flexDirection: 'row',
      alignItems: 'center',
      gap: HEADER_GAP,
      paddingTop: 10,
      paddingBottom: 14,
      backgroundColor: chrome.bg,
    },
    titleBlock: { flex: 1 },
    iconButton: {
      width: ICON_BUTTON_SIZE,
      height: ICON_BUTTON_SIZE,
      borderRadius: ICON_BUTTON_RADIUS,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: chrome.hover,
    },
    content: { padding: density.spacing, gap: density.spacing },
    dock: {
      gap: 8,
      paddingTop: 10,
      paddingHorizontal: density.spacing,
      paddingBottom: 14,
      backgroundColor: colours.surface,
      borderTopWidth: 1,
      borderTopColor: colours.border,
    },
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

export const iconGlyphStyle = {
  fontSize: TITLE_FONT_SIZE,
  fontWeight: '900',
} satisfies TextStyle;
