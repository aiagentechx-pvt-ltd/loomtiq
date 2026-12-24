import { loomtiqTheme, type ColorScheme, type ToneName } from './palette';

const darkTones = loomtiqTheme.dark.tones;

/**
 * Each tone for a filled chart part: 3:1 on the surface and on a muted track. In the dark scheme
 * the tones' own base colours already are.
 */
export const solidTones: Record<ColorScheme, Record<ToneName, string>> = {
  light: {
    cyan: '#1E8CA0',
    orange: '#C65D1E',
    violet: '#7B52C4',
    amber: '#B7791F',
    teal: '#2F8F55',
    blue: '#2F6FB5',
    rose: '#C23B3E',
    indigo: '#4757B8',
  },
  dark: {
    cyan: darkTones.cyan.base,
    orange: darkTones.orange.base,
    violet: darkTones.violet.base,
    amber: darkTones.amber.base,
    teal: darkTones.teal.base,
    blue: darkTones.blue.base,
    rose: darkTones.rose.base,
    indigo: darkTones.indigo.base,
  },
};
