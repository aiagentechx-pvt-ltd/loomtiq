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

export interface ChartLegendItem {
  label: string;
  /** Already formatted by the caller. */
  value?: string;
  /**
   * A tone draws a square: its base colour, or with `fill` the same soft or strong fill a tile
   * of that tone has. A series index (0 to 5) draws that series' marker.
   */
  swatch: { tone: SwatchTone; fill?: ToneFill } | { series: number };
}

function swatchTone(tone: SwatchTone): string {
  return tone === 'neutral' ? 'var(--lq-text-secondary)' : `var(--lq-tone-${tone})`;
}

function Swatch({ swatch }: { swatch: ChartLegendItem['swatch'] }) {
  if ('tone' in swatch) {
    const style: CSSProperties = swatch.fill
      ? {
          ...toneFill(swatch.tone, swatch.fill),
          borderStyle: 'solid',
          borderWidth: 1,
          boxSizing: 'border-box',
        }
      : { background: swatchTone(swatch.tone) };
    return <span className="lq-chart-swatch" aria-hidden="true" style={style} />;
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

/** A swatch, a word and an optional value for each part of a chart or meter. */
export function ChartLegend({ items }: { items: readonly ChartLegendItem[] }) {
  const t = useMessages();
  return (
    <ul className="lq-chart-legend" role="list" aria-label={t('form.chartLegend.label')}>
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`}>
          <Swatch swatch={item.swatch} />
          <span>{item.label}</span>
          {item.value ? <span className="lq-chart-legend-value">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}
