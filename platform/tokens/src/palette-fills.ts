export const buttonFills = {
  primary: '#146F7E',
  primaryHover: '#2C808A',
  primaryActive: '#0A4A57',
  danger: '#98343F',
  dangerHover: '#A6535A',
  dangerActive: '#73212D',
} as const;

/**
 * The tonal button's hover and pressed fills: primarySoft a step and two steps toward the primary,
 * each still 4.5:1 for the colorPrimaryText label.
 */
export const tonalButtonFills = {
  light: { hover: '#D5F3F5', pressed: '#C9EBED' },
  dark: { hover: '#20464D', pressed: '#265057' },
} as const;

export const tableHeader = {
  light: '#00789B',
  dark: '#0A7EA4',
} as const;

// Nunito first keeps Latin text in Nunito; the Noto faces cover Sinhala, Tamil, Bengali and Devanagari.
export const fontFamily =
  '"Nunito Variable", "Nunito", "Noto Sans Sinhala Variable", "Noto Sans Tamil Variable", "Noto Sans Bengali Variable", "Noto Sans Devanagari Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const fontFamilyCode =
  "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace";
