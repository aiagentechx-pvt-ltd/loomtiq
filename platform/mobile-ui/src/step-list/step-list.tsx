import { View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

export type StepState = 'done' | 'current' | 'waiting';

export interface Step {
  labelKey: MessageKey;
  /** Values for the placeholders in the label, such as the bin to scan. */
  labelValues?: MessageValues;
  state: StepState;
}

export interface StepListProps {
  steps: Step[];
}

const STEP_MIN_HEIGHT = 44;
const STEP_GAP = 10;
const STEP_FONT_SIZE = 15;
const MARK_SIZE = 28;
const MARK_FONT_SIZE = 13;
const DONE_MARK = '✓';
const STATE_KEY = {
  done: 'floor.step.done',
  current: 'floor.step.current',
  waiting: 'floor.step.waiting',
} as const satisfies Record<StepState, MessageKey>;

/** The mockups' numbered checklist: a tick for done, the number on a filled mark for current. */
export function StepList({ steps }: StepListProps) {
  const { colours, t } = useMobileUi();
  const markLook = {
    done: { fill: colours.positive, text: colours.chromeTextActive },
    current: { fill: colours.primary, text: colours.chromeTextActive },
    waiting: { fill: colours.disabledBg, text: colours.secondary },
  };

  return (
    <View>
      {steps.map((step, index) => {
        const look = markLook[step.state];
        const label = t(step.labelKey, step.labelValues);
        return (
          <View
            key={index}
            accessible
            accessibilityLabel={`${t(STATE_KEY[step.state])}, ${label}`}
            accessibilityState={{
              checked: step.state === 'done',
              selected: step.state === 'current',
            }}
            style={{
              minHeight: STEP_MIN_HEIGHT,
              flexDirection: 'row',
              alignItems: 'center',
              gap: STEP_GAP,
            }}
          >
            <View
              testID={`step-mark-${step.state}`}
              style={{
                width: MARK_SIZE,
                height: MARK_SIZE,
                borderRadius: MARK_SIZE / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: look.fill,
              }}
            >
              <KitText style={{ fontSize: MARK_FONT_SIZE, fontWeight: '900', color: look.text }}>
                {step.state === 'done' ? DONE_MARK : String(index + 1)}
              </KitText>
            </View>
            <KitText
              style={{
                flexShrink: 1,
                fontSize: STEP_FONT_SIZE,
                fontWeight: step.state === 'current' ? '700' : '400',
                color: colours.text,
              }}
            >
              {label}
            </KitText>
          </View>
        );
      })}
    </View>
  );
}
