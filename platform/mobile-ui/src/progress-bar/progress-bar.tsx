import { View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

export interface ProgressBarProps {
  /** Whole count of items finished. A count, not a quantity. */
  done: number;
  /** Whole count of items to finish; 0 draws an empty bar. */
  total: number;
}

const BAR_HEIGHT = 10;
const BAR_RADIUS = 5;
const FULL_PERCENT = 100;

/** The mockups' 10px progress bar; its accessibility value reads "74 of 120". */
export function ProgressBar({ done, total }: ProgressBarProps) {
  const { colours, t } = useMobileUi();
  const finished = Math.min(Math.max(done, 0), Math.max(total, 0));
  const percent = total > 0 ? Math.round((finished / total) * FULL_PERCENT) : 0;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: Math.max(total, 0),
        now: finished,
        text: t('floor.progress.value', { done, total }),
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
