import { View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

export interface ProgressBarProps {
  /**
   * Whole count of items finished. A count, not a quantity. Above `total` it counts as `total`,
   * for the fill and the spoken text alike: an over-receipt reads "120 of 120".
   */
  done: number;
  /** Whole count of items to finish; 0 draws an empty bar. */
  total: number;
}

const BAR_HEIGHT = 10;
const BAR_RADIUS = 5;
const FULL_PERCENT = 100;
const LEAST_STARTED_PERCENT = 1;
const MOST_UNFINISHED_PERCENT = 99;

/**
 * The mockups' 10px progress bar; its accessibility value reads "74 of 120". Started but unfinished work
 * never draws as empty or full: the fill stays between 1% and 99%.
 */
export function ProgressBar({ done, total }: ProgressBarProps) {
  const { colours, t } = useMobileUi();
  const finished = Math.min(Math.max(done, 0), Math.max(total, 0));
  const rounded = total > 0 ? Math.round((finished / total) * FULL_PERCENT) : 0;
  const unfinished = finished > 0 && finished < total;
  const percent = unfinished
    ? Math.min(Math.max(rounded, LEAST_STARTED_PERCENT), MOST_UNFINISHED_PERCENT)
    : rounded;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: Math.max(total, 0),
        now: finished,
        text: t('floor.progress.value', { done: finished, total }),
      }}
      style={{
        height: BAR_HEIGHT,
        borderRadius: BAR_RADIUS,
        overflow: 'hidden',
        backgroundColor: colours.disabledBg,
      }}
    >
      <View
        testID="progress-fill"
        style={{ width: `${percent}%`, height: '100%', backgroundColor: colours.primary }}
      />
    </View>
  );
}
