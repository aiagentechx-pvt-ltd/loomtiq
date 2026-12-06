import { Steps as AntSteps } from 'antd';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

type StepState = 'done' | 'current' | 'waiting';

interface StepEntry {
  key: string;
  label: string;
  state: StepState;
}

const antStatus = { done: 'finish', current: 'process', waiting: 'wait' } as const;

const stateWord: Record<StepState, MessageKey> = {
  done: 'status.stepDone',
  current: 'status.stepCurrent',
  waiting: 'status.stepWaiting',
};

/**
 * An ordered row of steps, each done, current or waiting. The state is always a word under the
 * label, never colour alone, and the current label carries `aria-current="step"`. Steps do not
 * respond to clicks.
 */
export function Steps({ steps }: { steps: readonly StepEntry[] }) {
  const message = useMessages();
  return (
    <AntSteps
      size="small"
      items={steps.map(({ key, label, state }) => ({
        key,
        status: antStatus[state],
        title: <span aria-current={state === 'current' ? 'step' : undefined}>{label}</span>,
        content: message(stateWord[state]),
      }))}
    />
  );
}
