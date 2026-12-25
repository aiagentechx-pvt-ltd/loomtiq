/**
 * Shell measures in px, from the Classic shell design. Sizes antd has a token for come from the
 * theme in `themes.ts` (the header controls are `controlHeight`); these are the ones it has not.
 */
export const shellMetrics = {
  headerHeight: 64,
  /** The header's buttons and fields: their `controlHeight` in the chrome theme. */
  headerControl: 40,
  /** A small control in the header: the header Button's `controlHeightSM`. */
  headerControlSmall: 28,
  railWidth: 76,
  /** The widest the labelled rail grows for a long label; past it the label breaks. */
  railMaxWidth: 96,
  railIconsWidth: 56,
  railPaddingBlock: 8,
  railPaddingInline: 6,
  railItemMinHeight: 52,
  railLabelFontSize: 11,
  /** The current module's marker bar, drawn on the edge of its rail item. */
  railMarkerWidth: 3,
  railMarkerInset: 10,
  glyphSize: 18,
  /** The bell, and the rail of the design's shell. */
  glyphSizeLarge: 22,
  avatar: 40,
  avatarFontSize: 13,
  brandMark: 22,
  /** The mark at the top of the rail of the design's shell. */
  railMark: 36,
  moduleBarHeight: 44,
  /** Each tab's inline padding; antd draws the underline inside it, so tabs sit 24 apart text to text. */
  moduleTabPadding: 12,
  screenLinkHeight: 36,
  /** A module or screen row in the side tree. */
  treeRowHeight: 28,
  /** The fly-out beside the rail, and the narrowest column of the mega menu. */
  flyWidth: 280,
  megaColumnWidth: 200,
  statusBarHeight: 26,
  statusDotSize: 8,
  keyHintFontSize: 11,
  /** Gap between title and body in the offline connection banner. */
  connectionBannerLineGap: 2,
  /** Minimum width of the banner text block before the waiting chip wraps beside it. */
  connectionBannerTextMinWidth: 300,
} as const;
