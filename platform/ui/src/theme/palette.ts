export type ColorScheme = 'light' | 'dark';
export type Density = 'compact' | 'comfortable' | 'spacious';
export type ToneName = 'cyan' | 'orange' | 'violet' | 'amber' | 'teal' | 'blue' | 'rose' | 'indigo';
export interface Tone {
  base: string;
  strong: string;
  soft: string;
  border: string;
}
export interface SchemeColours {
  canvas: string;
  surface: string;
  muted: string;
  text: string;
  secondary: string;
  border: string;
  controlBorder: string;
  primary: string;
  primarySoft: string;
  primaryBorder: string;
  positive: string;
  positiveSoft: string;
  negative: string;
  negativeSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  infoSoft: string;
  disabled: string;
  disabledBg: string;
  chromeBg: string;
  chromeText: string;
  chromeTextActive: string;
  chromeMarker: string;
  chromeHover: string;
  chromeBorder: string;
  backdrop: string;
  changedBg: string;
  changedBorder: string;
  shadowFloat: string;
  hover: string;
  inset: string;
  inverse: string;
  onInverse: string;
  onInverseSecondary: string;
  elevated: string;
  tones: Record<ToneName, Tone>;
  chart: readonly [string, string, string, string];
  avatars: readonly AvatarColour[];
  onAvatar: string;
}
interface AvatarColour {
  solid: string;
  ring: string;
}
export const loomtiqTheme: Record<ColorScheme, SchemeColours> = {
  light: {
    surface: '#FFFFFF',
    chromeTextActive: '#FFFFFF',
    chromeHover: 'rgba(255,255,255,0.08)',
    chromeBorder: 'rgba(255,255,255,0.08)',
    backdrop: 'rgba(15,23,42,0.40)',
    onInverse: '#FFFFFF',
    elevated: '#FFFFFF',
    tones: {
    },
    avatars: [
    ],
  },
  dark: {
    chromeTextActive: '#FFFFFF',
    chromeHover: 'rgba(255,255,255,0.08)',
    backdrop: 'rgba(0,0,0,0.65)',
    shadowFloat: '0 8px 24px -4px rgba(0,0,0,0.6), 0 2px 6px -2px rgba(0,0,0,0.4)',
    tones: {
    },
    avatars: [
      { solid: '#1D4ED8', ring: 'rgba(29,78,216,0.45)' },
      { solid: '#0F766E', ring: 'rgba(15,118,110,0.45)' },
      { solid: '#15803D', ring: 'rgba(21,128,61,0.45)' },
    ],
  },
};
export const chromeColourIds = [
  'ink',
  'cloud',
  'mist',
  'deep',
  'bright',
  'dark-teal',
  'graphite',
  'stone',
] as const;
export type ChromeColour = (typeof chromeColourIds)[number];
export interface ChromeSet {
  bg: string;
  text: string;
  textActive: string;
  marker: string;
  hover: string;
  border: string;
  field: string;
  fieldBorder: string;
  fieldHover?: string;
  fieldActive?: string;
  disabled: string;
  onMarker: string;
  current: string;
  selected?: string;
  buttonHover: string;
  onDark: boolean;
}
type ChromeSetValues = Omit<ChromeSet, 'onDark'>;
const white = (alpha: number) => `rgba(255,255,255,${alpha})`;
const deep: ChromeSetValues = {
  bg: '#146F7E',
  text: '#CDEFF3',
  textActive: '#FFFFFF',
  marker: '#E4BD73',
  hover: 'rgba(0,0,0,0.14)', // † board white at 0.14 holds the muted text under 4.5:1
  border: '#146F7E',
  field: 'rgba(0,0,0,0.2)', // † board white at 0.14 holds white text under 4.5:1
  fieldBorder: white(0.57), // † board white at 0.55 is under 3:1 on bg
  fieldHover: 'rgba(0,0,0,0.28)', // The board gives none; the field darkens, so these darken further.
  fieldActive: 'rgba(0,0,0,0.36)', // The board gives none.
  disabled: '#DEE4E5', // The board gives none; the dark disabled colour is under 4.5:1 on bg.
  onMarker: '#105864', // The board gives none; the set's bg is under 4.5:1 on the marker.
  current: '#FFFFFF',
  buttonHover: '#FFFFFF',
};
const bright: ChromeSetValues = {
  bg: '#35B3C7',
  text: '#123E45',
  textActive: '#0B2B30',
  marker: '#0B2B30',
  hover: white(0.3),
  border: '#35B3C7',
  field: white(0.35),
  fieldBorder: 'rgba(11,43,48,0.64)', // † board rgba(11,43,48,0.55) is under 3:1 on bg
  fieldHover: white(0.45), // The board gives none; the field lightens, so these lighten further.
  fieldActive: white(0.55), // The board gives none.
  disabled: '#333C3D', // The board gives none; the light disabled colour is under 4.5:1 on bg.
  onMarker: '#35B3C7', // The board gives none: the set's bg.
  current: '#0B2B30',
  buttonHover: '#0B2B30',
};
const darkTeal: ChromeSetValues = {
  bg: '#0B3A42',
  text: '#B6C3C4',
  textActive: '#FFFFFF',
  marker: '#2FD1C0',
  hover: white(0.1),
  border: white(0.08),
  field: white(0.08),
  fieldBorder: '#B6C3C4',
  fieldHover: white(0.12), // The board gives none; the field lightens, so these lighten further.
  fieldActive: white(0.16), // The board gives none.
  disabled: loomtiqTheme.dark.disabled, // The board gives none.
  onMarker: '#0B3A42', // The board gives none: the set's bg.
  current: '#FFFFFF',
  buttonHover: '#FFFFFF',
};
const graphite: ChromeSetValues = {
  bg: '#1D2425',
  text: '#B0BABB',
  textActive: '#FFFFFF',
  marker: '#E4BD73',
  hover: white(0.1),
  border: white(0.08),
  field: white(0.08),
  fieldBorder: '#B0BABB',
  fieldHover: white(0.12), // The board gives none; the field lightens, so these lighten further.
  fieldActive: white(0.16), // The board gives none.
  disabled: loomtiqTheme.dark.disabled, // The board gives none.
  onMarker: '#1D2425', // The board gives none: the set's bg.
  current: '#FFFFFF',
  buttonHover: '#FFFFFF',
};
const chromeSets: Record<Exclude<ChromeColour, 'ink' | 'stone'>, Record<ColorScheme, ChromeSet>> = {
  cloud: {
    light: {
      bg: '#FFFFFF',
      onDark: false,
    },
    dark: {
      onDark: true,
    },
  },
  mist: {
    light: {
      text: '#3E6268',
      field: '#FFFFFF',
      fieldBorder: '#5C8A91',
      onDark: false,
    },
    dark: {
      bg: '#12302F',
      text: '#9FC9CE',
      border: '#1E4A4F',
      onDark: true,
    },
  },
  deep: { light: { ...deep, onDark: true }, dark: { ...deep, onDark: true } },
  bright: { light: { ...bright, onDark: false }, dark: { ...bright, onDark: false } },
  'dark-teal': { light: { ...darkTeal, onDark: true }, dark: { ...darkTeal, onDark: true } },
  graphite: { light: { ...graphite, onDark: true }, dark: { ...graphite, onDark: true } },
};
};
export function chromeSet(colour: ChromeColour, scheme: ColorScheme): ChromeSet {
  if (colour === 'stone') return stone[scheme];
  if (colour !== 'ink') return chromeSets[colour][scheme];
  const c = loomtiqTheme[scheme];
  const field = loomtiqTheme.dark;
  return {
    bg: c.chromeBg,
    text: c.chromeText,
    textActive: c.chromeTextActive,
    marker: c.chromeMarker,
    hover: c.chromeHover,
    border: c.chromeBorder,
    field: field.muted,
    onMarker: c.chromeBg,
    current: c.chromeTextActive,
    onDark: true,
  };
}
export { buttonFills, tableHeader, fontFamily, fontFamilyCode } from './palette-fills';
