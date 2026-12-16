import { loomtiqTheme, type ColorScheme } from './palette';

const light = loomtiqTheme.light;
const dark = loomtiqTheme.dark;

/**
 * The six chart series colours. Series 5 and 6 are the rose and indigo tones, apart in hue from
 * the first four. In light each is a tone's strong shade (3:1 against the card surface); in dark
 * the base tone already is.
 */
export const chartSeriesColours: Record<ColorScheme, readonly string[]> = {
  light: [...light.chart, light.tones.rose.strong, light.tones.indigo.strong],
  dark: [...dark.chart, dark.tones.rose.base, dark.tones.indigo.base],
};

export type ChartMarker = 'circle' | 'square' | 'triangle' | 'diamond' | 'cross' | 'ring';
export type ChartDash = 'solid' | 'dashed' | 'dotted' | 'dash-dot' | 'long-dash' | 'solid-thin';

interface ChartSeriesMark {
  marker: ChartMarker;
  dash: ChartDash;
  /** SVG stroke-dasharray; "none" draws a solid line. */
  dashArray: string;
  strokeWidth: number;
}

/**
 * How series 1 to 6 differ without colour: each has its own marker, and neighbours differ in
 * dash pattern too. Index 0 is series 1.
 */
export const chartSeriesMarks: readonly ChartSeriesMark[] = [
  { marker: 'circle', dash: 'solid', dashArray: 'none', strokeWidth: 2 },
  { marker: 'square', dash: 'dashed', dashArray: '8 4', strokeWidth: 2 },
  { marker: 'triangle', dash: 'dotted', dashArray: '2 3', strokeWidth: 2 },
  { marker: 'diamond', dash: 'dash-dot', dashArray: '8 3 2 3', strokeWidth: 2 },
  { marker: 'cross', dash: 'long-dash', dashArray: '14 4', strokeWidth: 2 },
  { marker: 'ring', dash: 'solid-thin', dashArray: 'none', strokeWidth: 1 },
];
