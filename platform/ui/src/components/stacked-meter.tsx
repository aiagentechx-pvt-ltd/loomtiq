import type { CSSProperties } from 'react';
import { ChartLegend, type SwatchTone } from './chart-legend';
import { useUiKit } from '../provider/use-ui';
import { loomtiqTheme } from '../theme/palette';

export interface StackedMeterSegment {
  /** `neutral` is a grey for parts that are not yet a decision, such as In QC or Gap. */
  tone: SwatchTone;
  /** Words for the segment; joined into the meter's accessible name. */
  label: string;
  /** Share of the whole, 0–100. Segments must sum to at most 100. */
  percent: number;
  /** Already formatted by the caller; shown in the legend. */
  value?: string;
}

/**
 * One quantity split into coloured parts. The unused share stays empty track.
 * Percents that sum over 100 are refused. With `legend`, a swatch, word and value for each
 * segment sit below the bar. `size="cell"` is for a content-sized table cell, where the default
 * bar would collapse: it is at least 240px wide and 14px tall. The default fills its container and
 * is 8px tall.
 */
export function StackedMeter({
  segments,
  legend,
  size = 'default',
}: {
  segments: readonly StackedMeterSegment[];
  legend?: boolean;
  size?: 'default' | 'cell';
}) {
  const scheme = loomtiqTheme[useUiKit().colorScheme];
  const total = segments.reduce((sum, segment) => sum + segment.percent, 0);
  if (total > 100) {
    throw new Error(`StackedMeter total is ${total}, which is over 100`);
  }
  const name = segments.map((segment) => segment.label).join(', ');
  const meter = (
    <span
      className="lq-stacked-meter"
      data-size={size === 'cell' ? 'cell' : undefined}
      role="img"
      aria-label={name}
      style={{ width: '100%' }}
    >
      {segments.map((segment, index) => {
        const fillStyle: CSSProperties = {
          width: `${segment.percent}%`,
          background:
            segment.tone === 'neutral' ? scheme.secondary : scheme.tones[segment.tone].base,
        };
        return <span key={`${segment.label}-${index}`} style={fillStyle} />;
      })}
    </span>
  );
  if (!legend) {
    return meter;
  }
  return (
    <span className="lq-stacked-meter-group">
      {meter}
      <ChartLegend
        items={segments.map((segment) => ({
          label: segment.label,
          value: segment.value,
          swatch: { tone: segment.tone },
        }))}
      />
    </span>
  );
}
