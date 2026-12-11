import type { CSSProperties } from 'react';
import { useUiKit } from '../provider/use-ui';
import { loomtiqTheme, type ToneName } from '../theme/palette';

export interface StackedMeterSegment {
  tone: ToneName;
  /** Words for the segment; joined into the meter's accessible name. */
  label: string;
  /** Share of the whole, 0–100. Segments must sum to at most 100. */
  percent: number;
}

/**
 * One quantity split into coloured parts. The unused share stays empty track.
 * Percents that sum over 100 are refused.
 */
export function StackedMeter({ segments }: { segments: readonly StackedMeterSegment[] }) {
  const tones = loomtiqTheme[useUiKit().colorScheme].tones;
  const total = segments.reduce((sum, segment) => sum + segment.percent, 0);
  if (total > 100) {
    throw new Error(`StackedMeter total is ${total}, which is over 100`);
  }
  const name = segments.map((segment) => segment.label).join(', ');
  return (
    <span className="lq-stacked-meter" role="img" aria-label={name} style={{ width: '100%' }}>
      {segments.map((segment, index) => {
        const fillStyle: CSSProperties = {
          width: `${segment.percent}%`,
          background: tones[segment.tone].base,
        };
        return <span key={`${segment.label}-${index}`} style={fillStyle} />;
      })}
    </span>
  );
}
