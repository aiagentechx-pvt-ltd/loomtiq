import { theme, type ThemeConfig } from 'antd';
import {
  buttonFills,
  chromeSet,
  loomtiqTheme,
  fontFamily,
  fontFamilyCode,
  fontWeightHeading,
  fontWeightLabel,
  type ChromeColour,
  type ColorScheme,
  type Density,
  floorDensity,
} from './palette';
import { motion } from './motion';
import { shellMetrics } from './shell-metrics';

export const densityMetrics: Record<
  Density,
  {
    controlHeight: number;
    controlHeightSM: number;
    controlHeightLG: number;
    /** The base text size: the page text, the button label and the form label's size. */
    fontSize: number;
    /** Button and form label text. */
    controlFontSize: number;
    /** Padding and margin tokens, or null to keep antd's. */
    spacing: number | null;
    /** Text in fields, select options, table cells and grid cells. */
    dataFontSize: number;
    gridRowHeight: number;
    gridHeaderHeight: number;
    gridCellPadding: number;
    tableCellPaddingBlock: number;
  }
> = {
  compact: {
    controlHeight: 32,
    controlHeightSM: 24,
    controlHeightLG: 40,
    fontSize: 14,
    controlFontSize: 13,
    spacing: null,
    dataFontSize: 13,
    gridRowHeight: 36,
    gridHeaderHeight: 40,
    gridCellPadding: 16,
    tableCellPaddingBlock: 8,
  },
  // The C1–C3 canvas pages: 36 controls (28 and 40), 14px data, a 36 header over 44 rows.
  comfortable: {
    controlHeight: 36,
    controlHeightSM: 28,
    controlHeightLG: 40,
    fontSize: 14,
    controlFontSize: 13,
    spacing: null,
    dataFontSize: 14,
    gridRowHeight: 44,
    gridHeaderHeight: 36,
    gridCellPadding: 12,
    tableCellPaddingBlock: 10,
  },
  spacious: {
    controlHeight: 48,
    controlHeightSM: 36,
    controlHeightLG: 60,
    fontSize: 14,
    controlFontSize: 13,
    spacing: null,
    dataFontSize: 13,
    gridRowHeight: 56,
    gridHeaderHeight: 52,
    gridCellPadding: 16,
    tableCellPaddingBlock: 18,
  },
  // Factory floor screens: 48 controls, 18 text, black on white (Status-System, Floor).
  floor: {
    controlHeight: floorDensity.controlHeight,
    controlHeightSM: floorDensity.controlHeightSM,
    controlHeightLG: floorDensity.controlHeightLG,
    fontSize: floorDensity.fontSize,
    controlFontSize: floorDensity.fontSize,
    spacing: floorDensity.spacing,
    dataFontSize: floorDensity.fontSize,
    gridRowHeight: floorDensity.rowHeight,
    gridHeaderHeight: floorDensity.headerHeight,
    gridCellPadding: floorDensity.spacing,
    tableCellPaddingBlock: floorDensity.cellPaddingBlock,
  },
};

/** Folded side list width in px: `--lq-sider-collapsed-width` and the menu's collapsed width. */
export const siderCollapsedWidth = 64;

/** Page title size in px: `--lq-page-title-size`, the one size of a `PageFrame` title, as the mockups draw it. */
export const pageTitleSize = 24;

/** Seeds and aliases from loomtiq theme; the algorithm derives the rest. */
export function buildTheme(
  scheme: ColorScheme,
  density: Density,
  options: { motion?: boolean; page?: boolean } = {},
): ThemeConfig {
  const { page = true, ...rest } = options;
  const core = buildCoreTheme(scheme, density, rest);
  if (!page) {
    return core;
  }
  return {
    ...core,
    token: { ...core.token, controlItemBgHover: loomtiqTheme[scheme].hover },
    components: mergeComponents(core.components, pageColourComponents(scheme)),
  };
}

type Components = NonNullable<ThemeConfig['components']>;

function mergeComponents(base: ThemeConfig['components'], extra: Components): Components {
  const merged: Record<string, object> = { ...base };
  for (const [name, tokens] of Object.entries(extra)) {
    merged[name] = { ...merged[name], ...tokens };
  }
  return merged as Components;
}

/**
 * Colours the page theme adds from the C1–C3 canvas pages. The chrome theme leaves them out, so
 * the header and rail keep their own menu, tooltip and field colours.
 */
function pageColourComponents(scheme: ColorScheme): Components {
  const c = loomtiqTheme[scheme];
  const inverse = loomtiqTheme[scheme === 'dark' ? 'light' : 'dark'];
  const t = c.tones;
  const ring = (colour: string) => `0 0 0 1px ${colour}`;
  const field = {
    hoverBorderColor: c.text,
    activeBorderColor: c.primary,
    // A 1px ring outside the 1px border reads as the canvas's 2px focus border.
    activeShadow: ring(c.primary),
    errorActiveShadow: ring(c.negative),
    warningActiveShadow: ring(c.warning),
  };
  return {
    Alert: {
      // The canvas draws information in the primary colour, not the info blue.
      colorInfo: c.primary,
      colorInfoBg: c.primarySoft,
      colorInfoBorder: t.cyan.border,
      colorSuccess: c.positive,
      colorSuccessBg: c.positiveSoft,
      colorSuccessBorder: t.teal.border,
      colorWarning: c.warning,
      colorWarningBg: c.warningSoft,
      colorWarningBorder: t.orange.border,
      colorError: c.negative,
      colorErrorBg: c.negativeSoft,
      colorErrorBorder: t.rose.border,
    },
    Message: {
      contentBg: c.inverse,
      colorText: c.onInverse,
      // The status icons sit on the inverse surface, so they take the other scheme's colours.
      colorSuccess: inverse.positive,
      colorError: inverse.negative,
      colorWarning: inverse.warning,
      colorInfo: inverse.info,
    },
    Tooltip: { colorBgSpotlight: c.inverse, colorTextLightSolid: c.onInverse },
    Input: field,
    InputNumber: field,
    DatePicker: { ...field, cellHoverBg: c.hover },
    Select: {
      hoverBorderColor: c.text,
      activeBorderColor: c.primary,
      activeOutlineColor: c.primary,
      // A 1px ring, as on the other fields; antd draws 2px by default.
      controlOutlineWidth: 1,
      optionActiveBg: c.hover,
      multipleItemBg: c.inset,
      multipleItemBorderColor: 'transparent',
    },
    Switch: { colorTextQuaternary: c.controlBorder, colorTextTertiary: c.secondary },
    Segmented: {
      trackBg: scheme === 'dark' ? c.surface : c.muted,
      itemColor: c.secondary,
      itemSelectedBg: c.inverse,
      itemSelectedColor: c.onInverse,
    },
    Tabs: {
      itemColor: c.secondary,
      itemSelectedColor: c.primary,
      inkBarColor: c.primary,
      // antd uses this token only for the ink bar; the mockup's bar is 3px.
      lineWidthBold: 3,
    },
    Breadcrumb: {
      itemColor: c.secondary,
      linkColor: c.secondary,
      separatorColor: c.secondary,
      lastItemColor: c.text,
    },
    Pagination: { itemActiveBg: c.primarySoft },
    Progress: { defaultColor: c.primary, remainingColor: c.border },
    Table: {
      headerBg: c.tableHeader.fill,
      headerColor: c.tableHeader.text,
      headerSortHoverBg: c.tableHeader.active,
      headerSortActiveBg: c.tableHeader.active,
      fixedHeaderSortActiveBg: c.tableHeader.active,
      headerFilterHoverBg: c.tableHeader.active,
      headerSplitColor: 'transparent',
      rowHoverBg: c.hover,
      rowSelectedBg: c.primarySoft,
      rowSelectedHoverBg: c.primarySoft,
      footerBg: c.inset,
    },
  };
}

/** Sizes from the C1–C3 canvas that antd does not derive from the 36 control height. */
const comfortableSizes: Components = {
  Button: { paddingInline: 14, paddingInlineSM: 10, iconGap: 6 },
  // 9 + 9 padding and a 22px line make the 40px tab of the mockup.
  Tabs: { horizontalItemPadding: '9px 0', horizontalItemGutter: 24, lineHeight: 22 / 13 },
  Pagination: { itemSize: 28 },
  Checkbox: { controlInteractiveSize: 18 },
  Radio: { radioSize: 18, dotSize: 8 },
  Switch: { trackHeight: 20, trackMinWidth: 36, handleSize: 16, trackPadding: 2 },
  Segmented: { trackPadding: 3 },
  DatePicker: { cellHeight: 32, cellWidth: 32 },
  Steps: { iconSize: 24 },
};

function buildCoreTheme(
  scheme: ColorScheme,
  density: Density,
  options: { motion?: boolean },
): ThemeConfig {
  const config = coreTheme(scheme, density, options);
  return density === 'comfortable'
    ? { ...config, components: mergeComponents(config.components, comfortableSizes) }
    : config;
}

function coreTheme(
  scheme: ColorScheme,
  density: Density,
  options: { motion?: boolean },
): ThemeConfig {
  const c = loomtiqTheme[scheme];
  const metrics = densityMetrics[density];
  const data = metrics.dataFontSize;
  return {
    algorithm: scheme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
    cssVar: { prefix: 'lq', key: `${scheme}-${density}` },
    token: {
      colorPrimary: c.primary,
      colorError: c.negative,
      colorSuccess: c.positive,
      colorWarning: c.warning,
      colorInfo: c.info,
      colorLink: c.primary,
      colorTextBase: c.text,
      colorBgBase: c.surface,

      colorText: c.text,
      colorTextHeading: c.text,
      colorTextSecondary: c.secondary,
      colorTextDescription: c.secondary,
      colorTextTertiary: c.secondary,
      colorTextPlaceholder: c.secondary,
      colorTextDisabled: c.disabled,
      colorBgContainer: c.surface,
      colorBgElevated: c.elevated,
      colorBgLayout: c.canvas,
      colorFillTertiary: c.muted,
      colorFillAlter: c.muted,
      colorBorderSecondary: c.border,
      colorSplit: c.border,
      colorBorder: c.controlBorder,
      colorPrimaryText: c.primary,
      colorPrimaryBg: c.primarySoft,
      controlItemBgActive: c.primarySoft,
      colorPrimaryBorder: c.primary,
      colorErrorBg: c.negativeSoft,
      colorErrorText: c.negative,
      colorSuccessBg: c.positiveSoft,
      colorSuccessText: c.positive,
      colorWarningBg: c.warningSoft,
      colorWarningText: c.warning,
      colorInfoBg: c.infoSoft,
      colorInfoText: c.info,
      colorBgContainerDisabled: c.disabledBg,
      colorBgMask: c.backdrop,
      colorBgSpotlight: c.chromeBg,
      boxShadow: c.shadowFloat,
      boxShadowSecondary: c.shadowFloat,

      fontFamily,
      fontFamilyCode,
      fontSize: metrics.fontSize,
      fontSizeHeading1: 20,
      fontSizeHeading2: 16,
      fontSizeHeading3: 14,
      fontWeightStrong: Number(fontWeightHeading),
      borderRadius: 8,
      borderRadiusLG: 8,
      sizeUnit: 4,
      sizeStep: 4,
      controlHeight: metrics.controlHeight,
      controlHeightSM: metrics.controlHeightSM,
      controlHeightLG: metrics.controlHeightLG,
      ...(metrics.spacing === null ? {} : { padding: metrics.spacing, margin: metrics.spacing }),
      wireframe: false,
      motion: options.motion ?? true,
      motionDurationFast: `${motion.fast / 1000}s`,
      motionDurationMid: `${motion.mid / 1000}s`,
      motionDurationSlow: `${motion.slow / 1000}s`,
      motionEaseInOut: motion.ease,
      motionEaseOut: motion.ease,
    },
    components: {
      Button: {
        contentFontSize: metrics.controlFontSize,
        fontWeight: Number(fontWeightHeading),
        primaryShadow: 'none',
        defaultShadow: 'none',
        dangerShadow: 'none',
        ...(scheme === 'dark'
          ? {
              colorPrimary: buttonFills.primary,
              colorPrimaryHover: buttonFills.primaryHover,
              colorPrimaryActive: buttonFills.primaryActive,
              colorError: buttonFills.danger,
              colorErrorHover: buttonFills.dangerHover,
              colorErrorActive: buttonFills.dangerActive,
              primaryColor: '#FFFFFF',
              dangerColor: '#FFFFFF',
              // antd derives these from colorPrimaryHover and colorPrimaryActive, set above to
              // the light fills, which are too dark as text on a dark surface.
              defaultHoverColor: c.primary,
              defaultHoverBorderColor: c.primary,
              defaultActiveColor: c.primary,
              defaultActiveBorderColor: c.primary,
            }
          : {}),
      },
      // antd draws the count white on colorError; the derived dark error is too light for it.
      Badge: {
        colorError: buttonFills.danger,
        colorErrorHover: buttonFills.dangerHover,
        statusSize: shellMetrics.statusDotSize,
      },
      Input: { inputFontSize: data, inputFontSizeSM: data },
      InputNumber: { inputFontSize: data, inputFontSizeSM: data },
      DatePicker: {
        inputFontSize: data,
        inputFontSizeSM: data,
        borderRadiusSM: 8,
        borderRadiusLG: 8,
      },
      Select: {
        fontSize: data,
        optionFontSize: data,
        optionSelectedFontWeight: 400,
        borderRadiusLG: 8,
      },
      Tabs: { titleFontSize: metrics.controlFontSize, titleFontSizeSM: metrics.controlFontSize },
      Menu: { fontSize: 13, collapsedWidth: siderCollapsedWidth },
      Table: {
        cellFontSize: data,
        cellPaddingInline: 12,
        cellPaddingBlock: metrics.tableCellPaddingBlock,
        headerBg: c.muted,
        headerColor: c.secondary,
        // antd draws header cells at fontWeightStrong; ours are labels, not headings.
        fontWeightStrong: Number(fontWeightLabel),
      },
      Alert: {
        defaultPadding: '9px 10px 9px 14px',
        withDescriptionPadding: '12px 10px 12px 14px',
        withDescriptionIconSize: 18,
        // A string on purpose: antd drops a component token equal (===) to the global one, but
        // the Alert style still reads its variable, so a number 8 renders square corners. The
        // Alert token accepts a string; ThemeConfig merges it with the numeric global token.
        borderRadius: '8px' as unknown as number,
      },
      Message: { contentPadding: '10px 16px', borderRadiusLG: 8, fontSize: 13 },
      Modal: { borderRadiusLG: 12, titleFontSize: 16, titleLineHeight: 22 / 16 },
      Drawer: { footerPaddingBlock: 14, footerPaddingInline: 20 },
      Dropdown: { borderRadiusLG: 8, borderRadiusSM: 8 },
      Popover: { borderRadiusLG: 8 },
      Tooltip: { borderRadius: 8, fontSize: 12 },
      Form: { labelFontSize: metrics.controlFontSize, verticalLabelPadding: '0 0 6px' },
      Checkbox: { borderRadiusSM: 4 },
      Breadcrumb: { fontSize: 13, separatorMargin: 6 },
      Progress: { lineBorderRadius: 2 },
      Layout: { bodyBg: c.canvas, footerBg: c.surface, footerPadding: '0 16px' },
    },
  };
}

/**
 * Header and side menu, painted with one chrome colour set (Ink unless given): the dark theme
 * for a set with light text, else the light theme. It does not inherit the page theme, so no
 * page token reaches a chrome menu, popup or button.
 */
export function buildChromeTheme(
  scheme: ColorScheme,
  density: Density,
  options: { motion?: boolean; colour?: ChromeColour } = {},
): ThemeConfig {
  const { colour = 'ink', ...baseOptions } = options;
  const set = chromeSet(colour, scheme);
  const base = buildTheme(set.onDark ? 'dark' : 'light', density, { ...baseOptions, page: false });
  return {
    ...base,
    inherit: false,
    cssVar: { prefix: 'lq', key: `chrome-${colour}-${scheme}-${density}` },
    token: {
      ...base.token,
      // Names in the header and side menu are labels, not headings.
      fontWeightStrong: Number(fontWeightLabel),
      colorBgBase: set.bg,
      colorBgContainer: set.bg,
      colorBgLayout: set.bg,
      colorBgElevated: set.bg,
      colorTextBase: set.textActive,
      colorText: set.textActive,
      colorTextHeading: set.textActive,
      colorTextSecondary: set.text,
      colorTextTertiary: set.text,
      colorTextDescription: set.text,
      colorTextPlaceholder: set.text,
      colorTextDisabled: set.disabled,
      controlItemBgHover: set.hover,
      controlItemBgActive: set.hover,
      colorSplit: set.border,
      colorBgTextHover: set.hover,
      colorBgTextActive: set.hover,
      // The fill of the header search button and of a filled antd control in the chrome.
      colorFillTertiary: set.field,
      // A filled antd control's hover and pressed fills. Left to the algorithm when the set gives none.
      ...(set.fieldHover ? { colorFillSecondary: set.fieldHover } : {}),
      ...(set.fieldActive ? { colorFill: set.fieldActive } : {}),
      // The search field and the create button are outlined in this colour.
      colorBorder: set.fieldBorder,
      // antd's dark menu draws its focus outline in this colour.
      colorPrimaryBorder: set.textActive,
    },
    components: {
      ...base.components,
      Layout: {
        ...base.components?.Layout,
        headerBg: set.bg,
        siderBg: set.bg,
        triggerBg: set.bg,
        headerColor: set.textActive,
        headerHeight: shellMetrics.headerHeight,
        headerPadding: '0 16px',
      },
      Button: {
        ...base.components?.Button,
        // The header is one fixed band: its buttons and fields are 36 high and its small controls 28, in any density.
        controlHeight: shellMetrics.headerControl,
        controlHeightSM: shellMetrics.headerControlSmall,
        paddingInline: 8,
        paddingInlineSM: 8,
        contentFontSize: 14,
        contentFontSizeSM: 12,
        onlyIconSize: shellMetrics.glyphSize,
        // The create button and the search field sit on the set's field fill.
        defaultBg: set.field,
        defaultColor: set.textActive,
        // antd otherwise derives these from the primary hover, faint on a light set.
        defaultHoverColor: set.buttonHover,
        defaultActiveColor: set.buttonHover,
        defaultHoverBorderColor: set.buttonHover,
        defaultActiveBorderColor: set.buttonHover,
        textHoverBg: set.hover,
      },
      Input: {
        ...base.components?.Input,
        controlHeight: shellMetrics.headerControl,
        inputFontSize: 14,
        paddingInline: 12,
        colorBgContainer: set.field,
        hoverBorderColor: set.fieldBorder,
        activeBorderColor: set.fieldBorder,
        hoverBg: set.field,
        activeBg: set.field,
      },
      Menu: {
        ...base.components?.Menu,
        darkItemBg: set.bg,
        darkSubMenuItemBg: set.bg,
        darkPopupBg: set.bg,
        darkItemColor: set.text,
        darkGroupTitleColor: set.text,
        darkItemHoverColor: set.textActive,
        darkItemSelectedColor: set.current,
        darkItemHoverBg: set.hover,
        darkItemSelectedBg: set.selected ?? set.hover,
        // A chrome menu may be drawn in either menu theme; on a light set both read the set.
        ...(set.onDark
          ? {}
          : {
              itemBg: set.bg,
              subMenuItemBg: set.bg,
              popupBg: set.bg,
              itemColor: set.text,
              groupTitleColor: set.text,
              itemHoverColor: set.textActive,
              itemSelectedColor: set.current,
              itemHoverBg: set.hover,
              itemSelectedBg: set.selected ?? set.hover,
            }),
        itemHeight: 40,
        iconSize: 16,
      },
    },
  };
}

/** The screen list, the module bar and the status bar, in the page theme (menus 14px, buttons 26 high). */
export const shellRegionThemes = (scheme: ColorScheme) =>
  ({
    screenList: {
      components: {
        Menu: {
          fontSize: 14,
          itemHeight: shellMetrics.screenLinkHeight,
          itemMarginBlock: 2,
          itemMarginInline: 0,
          itemPaddingInline: 12,
          itemBorderRadius: 8,
          groupTitleFontSize: 14,
        },
      },
    },
    // The side tree: compact rows, so a module's screens and the module list fit one column.
    navTree: {
      components: {
        Menu: {
          fontSize: 13,
          itemHeight: shellMetrics.treeRowHeight,
          itemMarginBlock: 2,
          itemMarginInline: 0,
          itemBorderRadius: 6,
          subMenuItemBorderRadius: 6,
          collapsedIconSize: shellMetrics.glyphSize,
          activeBarBorderWidth: 0,
          groupTitleFontSize: 12,
        },
      },
    },
    moduleBar: {
      components: {
        Menu: {
          fontSize: 14,
          horizontalLineHeight: `${shellMetrics.moduleBarHeight}px`,
          itemPaddingInline: shellMetrics.moduleTabPadding,
          itemMarginInline: 0,
          itemColor: loomtiqTheme[scheme].secondary,
        },
      },
    },
    statusBar: {
      components: {
        Button: {
          controlHeightSM: shellMetrics.statusBarHeight,
          paddingInlineSM: 8,
          borderRadiusSM: 4,
          contentFontSizeSM: 12,
          iconGap: 6,
        },
      },
    },
  }) satisfies Record<string, ThemeConfig>;
