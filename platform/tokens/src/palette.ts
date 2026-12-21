export type ColorScheme = 'light' | 'dark';
export type Density = 'compact' | 'comfortable' | 'spacious' | 'floor';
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
  tableHeader: { fill: string; text: string; active: string; idle: string };
  text: string;
  secondary: string;
  border: string;
  controlBorder: string;
  primary: string;
  link: string;
  linkHover: string;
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
    canvas: '#FAFAFA',
    surface: '#FFFFFF',
    muted: '#F4F7F7',
    tableHeader: { fill: '#00789B', text: '#FFFFFF', active: '#00647F', idle: '#B2D7E1' },
    text: '#283739',
    secondary: '#58696C',
    border: '#E4E4E4',
    controlBorder: '#7C8E90',
    primary: '#146F7E',
    link: '#1B6688',
    linkHover: '#0E4A64',
    primarySoft: '#E6FFFF',
    primaryBorder: '#B7E8EE',
    positive: '#16634F',
    positiveSoft: '#EAFBF5',
    negative: '#98343F',
    negativeSoft: '#FFF0F0',
    warning: '#854416',
    warningSoft: '#FFF3E9',
    info: '#2C6090',
    infoSoft: '#F0F6FC',
    disabled: '#5F6F72', // † kit #8E8E8E is under 4.5:1 on white and on disabledBg
    disabledBg: '#EEEEEE',
    chromeBg: '#15272B',
    chromeText: '#B0C0C2',
    chromeTextActive: '#FFFFFF',
    chromeMarker: '#E4BD73',
    chromeHover: 'rgba(255,255,255,0.08)',
    chromeBorder: 'rgba(255,255,255,0.08)',
    backdrop: 'rgba(15,23,42,0.40)',
    changedBg: '#FFF7E8',
    changedBorder: '#74551B',
    shadowFloat: '0 8px 24px -4px rgba(34,58,79,0.16), 0 2px 6px -2px rgba(34,58,79,0.10)',
    hover: '#F4F7F7',
    inset: '#F4F7F7',
    inverse: '#15272B',
    onInverse: '#FFFFFF',
    onInverseSecondary: '#B0C0C2',
    elevated: '#FFFFFF',
    tones: {
      cyan: { base: '#35B3C7', strong: '#146F7E', soft: '#E6FFFF', border: '#B7E8EE' },
      orange: { base: '#F8A269', strong: '#854416', soft: '#FFF3E9', border: '#F7D9C0' },
      violet: { base: '#AD97D8', strong: '#68518C', soft: '#F5F1FA', border: '#E2D8EF' },
      amber: { base: '#E4BD73', strong: '#74551B', soft: '#FFF7E8', border: '#EFDEBC' },
      teal: { base: '#6CDCC0', strong: '#16634F', soft: '#EAFBF5', border: '#C7EEE2' },
      blue: { base: '#7DAEDD', strong: '#2C6090', soft: '#F0F6FC', border: '#D6E6F5' },
      rose: { base: '#F78587', strong: '#98343F', soft: '#FFF0F0', border: '#F8D2D5' },
      indigo: { base: '#8B9DCC', strong: '#4D5F91', soft: '#F0F3FA', border: '#DDE3F0' },
    },
    chart: ['#146F7E', '#68518C', '#854416', '#16634F'],
    avatars: [
      { solid: '#1D4ED8', ring: '#DBEAFE' },
      { solid: '#0F766E', ring: '#CCFBF1' },
      { solid: '#7E22CE', ring: '#F3E8FF' },
      { solid: '#C2410C', ring: '#FFEDD5' },
      { solid: '#BE185D', ring: '#FCE7F3' },
      { solid: '#15803D', ring: '#DCFCE7' },
    ],
    onAvatar: '#FFFFFF',
  },
  dark: {
    canvas: '#111F22',
    surface: '#192C30',
    muted: '#21373B',
    tableHeader: { fill: '#0B5A70', text: '#FFFFFF', active: '#08475A', idle: '#B6CED4' },
    text: '#EAF2F3',
    secondary: '#B0C0C2',
    border: '#334B50',
    controlBorder: '#7F989D',
    primary: '#7DD5E1',
    link: '#7BC0D8',
    linkHover: '#A6D5E6',
    primarySoft: '#183A40',
    primaryBorder: '#35626B',
    positive: '#8BE0C8',
    positiveSoft: '#173B32',
    negative: '#FFB2B5',
    negativeSoft: '#402C31',
    warning: '#F8B785',
    warningSoft: '#3D3026',
    info: '#A7C9ED',
    infoSoft: '#223547',
    disabled: '#9DB0B3', // † lightened to hold 4.5:1 on disabledBg
    disabledBg: '#293E43',
    chromeBg: '#0B1618',
    chromeText: '#B0C0C2',
    chromeTextActive: '#FFFFFF',
    chromeMarker: '#E4BD73',
    chromeHover: 'rgba(255,255,255,0.08)',
    chromeBorder: '#21373B',
    backdrop: 'rgba(0,0,0,0.65)',
    changedBg: '#383323',
    changedBorder: '#E9CC94',
    shadowFloat: '0 8px 24px -4px rgba(0,0,0,0.6), 0 2px 6px -2px rgba(0,0,0,0.4)',
    hover: '#334B50',
    inset: '#111F22',
    inverse: '#EAF2F3',
    onInverse: '#111F22',
    onInverseSecondary: '#58696C',
    elevated: '#21373B',
    tones: {
      cyan: { base: '#35B3C7', strong: '#7DD5E1', soft: '#183A40', border: '#35626B' },
      orange: { base: '#F8A269', strong: '#F8B785', soft: '#3D3026', border: '#755842' },
      violet: { base: '#AD97D8', strong: '#CCB8E9', soft: '#332D42', border: '#615774' },
      amber: { base: '#E4BD73', strong: '#E9CC94', soft: '#383323', border: '#6D6145' },
      teal: { base: '#6CDCC0', strong: '#8BE0C8', soft: '#173B32', border: '#3A6C5F' },
      blue: { base: '#7DAEDD', strong: '#A7C9ED', soft: '#223547', border: '#4A6179' },
      rose: { base: '#F78587', strong: '#FFB2B5', soft: '#402C31', border: '#795459' },
      indigo: { base: '#8B9DCC', strong: '#BCC9EC', soft: '#2B3446', border: '#566178' },
    },
    chart: ['#35B3C7', '#AD97D8', '#F8A269', '#6CDCC0'],
    avatars: [
      { solid: '#1D4ED8', ring: 'rgba(29,78,216,0.45)' },
      { solid: '#0F766E', ring: 'rgba(15,118,110,0.45)' },
      { solid: '#7E22CE', ring: 'rgba(126,34,206,0.45)' },
      { solid: '#C2410C', ring: 'rgba(194,65,12,0.45)' },
      { solid: '#BE185D', ring: 'rgba(190,24,93,0.45)' },
      { solid: '#15803D', ring: 'rgba(21,128,61,0.45)' },
    ],
    onAvatar: '#FFFFFF',
  },
};
export const chromeColourIds = [
  'ink',
  'teal',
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
const tealChrome: ChromeSetValues = {
  bg: '#034F63',
  text: '#E4F2F7',
  textActive: '#FFFFFF',
  marker: '#7FD8F0',
  hover: '#04627A',
  border: white(0.08),
  field: 'rgba(0,0,0,0.2)',
  fieldBorder: white(0.57),
  fieldHover: 'rgba(0,0,0,0.28)',
  fieldActive: 'rgba(0,0,0,0.36)',
  disabled: '#A8C4CC',
  onMarker: '#034F63',
  current: '#FFFFFF',
  buttonHover: '#FFFFFF',
};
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
  teal: { light: { ...tealChrome, onDark: true }, dark: { ...tealChrome, onDark: true } },
  cloud: {
    light: {
      bg: '#FFFFFF',
      text: '#58696C',
      textActive: '#283739',
      marker: '#146F7E',
      hover: 'rgba(20,111,126,0.08)',
      border: '#E4E4E4',
      field: '#F4F7F7',
      fieldBorder: '#7C8E90',
      fieldHover: '#E9EFEF', // The board gives none; the field darkens, so these darken further.
      fieldActive: '#DDE5E6', // The board gives none.
      disabled: loomtiqTheme.light.disabled, // The board gives none.
      onMarker: '#FFFFFF', // The board gives none: the set's bg.
      current: '#146F7E',
      buttonHover: '#283739',
      onDark: false,
    },
    dark: {
      bg: '#192C30',
      text: '#B0C0C2',
      textActive: '#EAF2F3',
      marker: '#7DD5E1',
      hover: 'rgba(125,213,225,0.12)',
      border: '#334B50',
      field: '#21373B',
      fieldBorder: '#7F989D',
      fieldHover: '#2A444A', // The board gives none; the field lightens, so these lighten further.
      fieldActive: '#335057', // The board gives none.
      disabled: loomtiqTheme.dark.disabled, // The board gives none.
      onMarker: '#192C30', // The board gives none: the set's bg.
      current: '#7DD5E1',
      buttonHover: '#EAF2F3',
      onDark: true,
    },
  },
  mist: {
    light: {
      bg: '#E6F6F8',
      text: '#3E6268',
      textActive: '#183A40',
      marker: '#146F7E',
      hover: 'rgba(20,111,126,0.1)',
      border: '#B7E8EE',
      field: '#FFFFFF',
      fieldBorder: '#5C8A91',
      fieldHover: '#F1FAFB', // The board gives none; the field is white, so these step toward the darker bg.
      fieldActive: '#DDF1F4', // The board gives none.
      disabled: loomtiqTheme.light.disabled, // The board gives none.
      onMarker: '#E6F6F8', // The board gives none: the set's bg.
      current: '#146F7E',
      buttonHover: '#183A40',
      onDark: false,
    },
    dark: {
      bg: '#12302F',
      text: '#9FC9CE',
      textActive: '#E6FFFF',
      marker: '#7DD5E1',
      hover: 'rgba(125,213,225,0.12)',
      border: '#1E4A4F',
      field: '#183A40',
      fieldBorder: '#7F989D',
      fieldHover: '#1F4750', // The board gives none; the field lightens, so these lighten further.
      fieldActive: '#27535C', // The board gives none.
      disabled: loomtiqTheme.dark.disabled, // The board gives none.
      onMarker: '#12302F', // The board gives none: the set's bg.
      current: '#7DD5E1',
      buttonHover: '#E6FFFF',
      onDark: true,
    },
  },
  deep: { light: { ...deep, onDark: true }, dark: { ...deep, onDark: true } },
  bright: { light: { ...bright, onDark: false }, dark: { ...bright, onDark: false } },
  'dark-teal': { light: { ...darkTeal, onDark: true }, dark: { ...darkTeal, onDark: true } },
  graphite: { light: { ...graphite, onDark: true }, dark: { ...graphite, onDark: true } },
};
const stone: Record<ColorScheme, ChromeSet> = {
  light: { ...chromeSets.cloud.light, bg: loomtiqTheme.light.muted, hover: '#E7EDED', field: '#FFFFFF', selected: '#DCEEF0' },
  dark: { ...chromeSets.cloud.dark, bg: '#0B1618', hover: '#18282C', selected: '#183A40' },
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
    fieldBorder: field.controlBorder,
    disabled: field.disabled,
    onMarker: c.chromeBg,
    current: c.chromeTextActive,
    buttonHover: field.primary,
    onDark: true,
  };
}
export { buttonFills, tableHeader, fontFamily, fontFamilyCode } from './palette-fills';
