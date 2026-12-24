import type { ColorScheme, ToneName } from './palette';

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
    cyan: '#35B3C7',
    orange: '#F8A269',
    violet: '#AD97D8',
    amber: '#E4BD73',
    teal: '#6CDCC0',
    blue: '#7DAEDD',
    rose: '#F78587',
    indigo: '#8B9DCC',
  },
};
