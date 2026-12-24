import type { CSSProperties } from 'react';
import { chartSeriesMarks } from '@loomtiq/tokens';
import { MarkerGlyph } from './chart-marker';
import { useMessages } from '../provider/use-ui';
import { toneFill, type ToneFill } from './tone-fill';
import type { ToneName } from '../theme/palette';

const SWATCH_SIZE = 12;
const MARKER_RADIUS = 4.5;

/** A tone from the palette, or the neutral grey. */
export type SwatchTone = ToneName | 'neutral';

interface ToneSwatch {
  tone: SwatchTone;
  fill?: ToneFill | 'solid';
}

export interface ChartLegendItem {
  label: string;
  /** Already formatted by the caller. */
  value?: string;
  /**
   * A tone draws a square: its base colour, or with `fill` the same soft or strong fill a tile
   * of that tone has, or with `solid` the colour of a large meter's part. A series index (0 to 5) draws that series' marker.
   */
  swatch: ToneSwatch | { series: number };
  /** Opens what the part stands for. The word and value then are a button. */
  onOpen?: () => void;
}

function swatchColour(tone: SwatchTone, shade: 'base' | 'solid'): string {
  if (tone === 'neutral') {
    return 'var(--lq-text-secondary)';
  }
  return shade === 'solid' ? `var(--lq-tone-${tone}-solid)` : `var(--lq-tone-${tone})`;
}

function squareStyle({ tone, fill }: ToneSwatch): CSSProperties {
  if (fill === undefined || fill === 'solid') {
    return { background: swatchColour(tone, fill ?? 'base') };
  }
  return {
    ...toneFill(tone, fill),
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
  };
}

function Swatch({ swatch }: { swatch: ChartLegendItem['swatch'] }) {
  if ('tone' in swatch) {
    return <span className="lq-chart-swatch" aria-hidden="true" style={squareStyle(swatch)} />;
  }
  const mark = chartSeriesMarks[swatch.series];
  if (!mark) {
    throw new Error(`ChartLegend series ${swatch.series} is not one of 0 to 5`);
  }
  return (
    <svg
      className="lq-chart-swatch-marker"
      width={SWATCH_SIZE}
      height={SWATCH_SIZE}
      aria-hidden="true"
      focusable="false"
      style={{ color: `var(--lq-chart-series-${swatch.series + 1})` }}
    >
      <MarkerGlyph
        marker={mark.marker}
        x={SWATCH_SIZE / 2}
        y={SWATCH_SIZE / 2}
        radius={MARKER_RADIUS}
      />
    </svg>
  );
}

function LegendText({ label, value, onOpen }: ChartLegendItem) {
  const word = <span>{label}</span>;
  const figure = value ? <span className="lq-chart-legend-value">{value}</span> : null;
  if (!onOpen) {
    return (
      <>
        {word}
        {figure}
      </>
    );
  }
  // The space keeps the word and the value apart in the button's name.
  return (
    <button type="button" className="lq-chart-legend-open" onClick={onOpen}>
      {word} {figure}
    </button>
  );
}

/** A swatch, a word and an optional value for each part of a chart or meter. */
export function ChartLegend({ items }: { items: readonly ChartLegendItem[] }) {
  const t = useMessages();
  return (
    <ul className="lq-chart-legend" role="list" aria-label={t('form.chartLegend.label')}>
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`}>
          <Swatch swatch={item.swatch} />
          <LegendText {...item} />
        </li>
      ))}
    </ul>
  );
}
