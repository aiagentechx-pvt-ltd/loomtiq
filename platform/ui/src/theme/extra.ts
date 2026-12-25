import type { CSSProperties } from 'react';
import {
  chartSeriesColours,
  chromeSet,
  loomtiqTheme,
  solidTones,
  fontFamily,
  type ChromeSet,
  type ColorScheme,
  type Density,
  type ToneName,
} from './palette';
import {
  fontWeightEmphasis,
  fontWeightFigure,
  fontWeightHeading,
  fontWeightLabel,
  motion,
} from '@loomtiq/tokens';
import { shellMetrics } from './shell-metrics';
import { densityMetrics, pageTitleSize, siderCollapsedWidth } from './themes';

const toneNames: readonly ToneName[] = [
  'cyan',
  'orange',
  'violet',
  'amber',
  'teal',
  'blue',
  'rose',
  'indigo',
];

/** Colours and measures that are not Ant Design tokens. */
export function extraTokens(scheme: ColorScheme, density: Density) {
  const c = loomtiqTheme[scheme];
  const m = densityMetrics[density];
  return {
    colorFocusRing: c.primary,
    colorChangedBg: c.changedBg,
    colorChangedBorder: c.changedBorder,
    colorInverse: c.inverse,
    colorInverseText: c.onInverse,
    colorInverseTextSecondary: c.onInverseSecondary,
    fontWeightLabel,
    fontWeightEmphasis,
    fontWeightFigure,
    fontWeightHeading,
    siderCollapsedWidth: `${siderCollapsedWidth}px`,
    pageTitleSize: `${pageTitleSize}px`,
    headerHeight: `${shellMetrics.headerHeight}px`,
    gridRowHeight: `${m.gridRowHeight}px`,
    gridHeaderHeight: `${m.gridHeaderHeight}px`,
  } as const;
}

/** The set as the `--lq-chrome-*` variables, for a region's inline style. */
export function chromeVars(set: ChromeSet): Record<`--lq-chrome-${string}`, string> {
  return {
    '--lq-chrome-bg': set.bg,
    '--lq-chrome-text': set.text,
    '--lq-chrome-text-active': set.textActive,
    '--lq-chrome-marker': set.marker,
    '--lq-chrome-hover': set.hover,
    '--lq-chrome-on-marker': set.onMarker,
    '--lq-chrome-current': set.current,
    '--lq-chrome-border': set.border,
    // Not read yet: the colour preview in step 3 reads these two (spec section 6).
    '--lq-chrome-field': set.field,
    '--lq-chrome-field-border': set.fieldBorder,
  };
}

function appendSchemeExtras(
  vars: Record<string, string>,
  c: (typeof loomtiqTheme)[ColorScheme],
  scheme: ColorScheme,
): void {
  for (const name of toneNames) {
    const tone = c.tones[name];
    vars[`--lq-tone-${name}`] = tone.base;
    vars[`--lq-tone-${name}-strong`] = tone.strong;
    vars[`--lq-tone-${name}-soft`] = tone.soft;
    vars[`--lq-tone-${name}-border`] = tone.border;
    vars[`--lq-tone-${name}-solid`] = solidTones[scheme][name];
  }
  chartSeriesColours[scheme].forEach((colour, i) => {
    vars[`--lq-chart-series-${i + 1}`] = colour;
  });
  c.avatars.forEach((colour, i) => {
    vars[`--lq-avatar-${i + 1}`] = colour.solid;
    vars[`--lq-avatar-${i + 1}-ring`] = colour.ring;
  });
  vars['--lq-avatar-text'] = c.onAvatar;
}

/** Variables the shell sets where they apply. These are the values outside it. */
const shellPlaceVariables = {
  '--lq-rail-width': `${shellMetrics.railIconsWidth}px`,
  '--lq-rail-glyph': `${shellMetrics.glyphSize}px`,
  '--lq-page-inset-block': '0px',
  '--lq-page-inset-inline': '0px',
};

export function extraCssVariables(scheme: ColorScheme, density: Density): CSSProperties {
  const c = loomtiqTheme[scheme];
  const t = extraTokens(scheme, density);
  const ink = chromeSet('ink', scheme);
  const vars: Record<string, string> = {
    '--lq-font': fontFamily,
    '--lq-canvas': c.canvas,
    '--lq-surface': c.surface,
    '--lq-text': c.text,
    '--lq-text-secondary': c.secondary,
    '--lq-border': c.border,
    '--lq-muted': c.muted,
    '--lq-table-header': c.tableHeader.fill,
    '--lq-table-header-text': c.tableHeader.text,
    '--lq-table-header-active': c.tableHeader.active,
    '--lq-table-header-idle': c.tableHeader.idle,
    '--lq-primary-soft': c.primarySoft,
    '--lq-warning': c.warning,
    '--lq-warning-soft': c.warningSoft,
    '--lq-negative-soft': c.negativeSoft,
    '--lq-control-border': c.controlBorder,
    '--lq-disabled': c.disabled,
    '--lq-primary': c.primary,
    '--lq-primary-tint': c.primaryBorder,
    '--lq-negative': c.negative,
    '--lq-inset': c.inset,
    '--lq-hover': c.hover,
    '--lq-chrome-bg': c.chromeBg,
    '--lq-chrome-text': c.chromeText,
    '--lq-chrome-text-active': c.chromeTextActive,
    '--lq-chrome-marker': c.chromeMarker,
    '--lq-chrome-hover': c.chromeHover,
    '--lq-chrome-on-marker': ink.onMarker,
    '--lq-chrome-current': ink.current,
    '--lq-color-focus-ring': t.colorFocusRing,
    '--lq-color-changed-bg': t.colorChangedBg,
    '--lq-color-changed-border': t.colorChangedBorder,
    '--lq-color-inverse': t.colorInverse,
    '--lq-color-inverse-text': t.colorInverseText,
    '--lq-color-inverse-text-secondary': t.colorInverseTextSecondary,
    '--lq-font-weight-label': t.fontWeightLabel,
    '--lq-font-weight-emphasis': t.fontWeightEmphasis,
    '--lq-font-weight-figure': t.fontWeightFigure,
    '--lq-font-weight-heading': t.fontWeightHeading,
    '--lq-sider-collapsed-width': t.siderCollapsedWidth,
    ...shellPlaceVariables,
    '--lq-page-title-size': t.pageTitleSize,
    '--lq-header-height': t.headerHeight,
    '--lq-grid-row-height': t.gridRowHeight,
    '--lq-grid-header-height': t.gridHeaderHeight,
    '--lq-motion-fast': `${motion.fast}ms`,
    '--lq-motion-mid': `${motion.mid}ms`,
    '--lq-motion-slow': `${motion.slow}ms`,
    '--lq-motion-ease': motion.ease,
    '--lq-motion-ease-exit': motion.easeExit,
  };
  appendSchemeExtras(vars, c, scheme);
  return vars as CSSProperties;
}
