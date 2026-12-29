import type { CSSProperties } from 'react';
import { ChartLegend, type SwatchTone } from './chart-legend';
import { useUiKit } from '../provider/use-ui';
import { loomtiqTheme, solidTones, type ColorScheme } from '../theme/palette';

export interface StackedMeterSegment {
  /** `neutral` is a grey for parts that are not yet a decision, such as In QC or Gap. */
  tone: SwatchTone;
  /** Words for the segment; joined into the meter's accessible name. */
  label: string;
  /** Share of the whole, 0–100. Segments must sum to at most 100. */
  percent: number;
  /** Already formatted by the caller; shown in the legend. */
  value?: string;
  /** Opens what the segment stands for, from its word in the legend. Needs `legend`. */
  onOpen?: () => void;
}

const FULL_PERCENT = 100;
/** Tenths that add up to 100 can sum to a hair more, such as 2.2 + 85.9 + 11.9. */
const ROUNDING_TOLERANCE = 1e-9;

type MeterSize = 'default' | 'cell' | 'cell-narrow' | 'large';

function segmentColour(scheme: ColorScheme, tone: SwatchTone, size: MeterSize): string {
  if (tone === 'neutral') {
    return loomtiqTheme[scheme].secondary;
  }
  return size === 'large' ? solidTones[scheme][tone] : loomtiqTheme[scheme].tones[tone].base;
}

/**
 * One quantity split into coloured parts. The unused share stays empty track. Percents that sum
 * over 100 are refused. With `legend`, a swatch, word and value for each segment sit below the
 * bar. `size="cell"` is for a content-sized table cell, where the default bar would collapse: it
 * is at least 240px wide and 14px tall. `size="cell-narrow"` is the same at 120px, for a table
 * with many columns. The default fills its container and is 8px tall. `size="large"` is for a
 * dashboard card: 24px tall, in the tones' solid colours.
 */
export function StackedMeter({
  segments,
  legend,
  size = 'default',
}: {
  segments: readonly StackedMeterSegment[];
  legend?: boolean;
  size?: MeterSize;
}) {
  const { colorScheme } = useUiKit();
  const total = segments.reduce((sum, segment) => sum + segment.percent, 0);
  if (total > FULL_PERCENT + ROUNDING_TOLERANCE) {
    throw new Error(`StackedMeter total is ${total}, which is over ${FULL_PERCENT}`);
  }
  const name = segments.map((segment) => segment.label).join(', ');
  const meter = (
    <span
      className="lq-stacked-meter"
      data-size={size === 'default' ? undefined : size}
      role="img"
      aria-label={name}
      style={{ width: '100%' }}
    >
      {segments.map((segment, index) => {
        const fillStyle: CSSProperties = {
          width: `${segment.percent}%`,
          background: segmentColour(colorScheme, segment.tone, size),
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
          swatch: { tone: segment.tone, fill: size === 'large' ? 'solid' : undefined },
          onOpen: segment.onOpen,
        }))}
      />
    </span>
  );
}
