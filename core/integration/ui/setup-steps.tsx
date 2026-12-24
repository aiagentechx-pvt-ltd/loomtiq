import type { Connection } from '@loomtiq/contracts';
import { Steps } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const setupSteps = ['choose', 'connect', 'flows', 'map', 'test', 'live'] as const;
type SetupStep = (typeof setupSteps)[number];

interface SetupProgress {
  connection: Connection | null;
  hasAdapter: boolean;
  hasPassedTest: boolean;
}

/**
 * A test is not stored, so a connection that already sends is live without one in
 * this visit. A paused connection with every step done has no current step.
 */
function currentStep(isDone: Record<Exclude<SetupStep, 'live'>, boolean>, isActive: boolean) {
  const isSending = isDone.connect && isDone.flows && isDone.map && isActive;
  return isSending ? 'live' : setupSteps.find((step) => step !== 'live' && !isDone[step]);
}

/** How far the setup is, as pills: the current step is the first one still to do. */
export function SetupSteps({ connection, hasAdapter, hasPassedTest }: SetupProgress) {
  const t = useMessages();
  const isDone = {
    choose: hasAdapter,
    connect: connection !== null,
    flows: connection?.flows.some((flow) => flow.state === 'on') ?? false,
    map: connection !== null && connection.unitMappingsVersion > 0,
    test: hasPassedTest,
    // Live is where the setup ends: it is the current step or still to come, never done.
    live: false,
  };
  const current = currentStep(isDone, connection?.state === 'active');
  return (
    <nav aria-label={t('integration.setup.step.label')}>
      <Steps
        look="pills"
        steps={setupSteps.map((step) => {
          const reached = isDone[step] ? 'done' : 'waiting';
          return {
            key: step,
            label: t(`integration.setup.step.${step}`),
            state: step === current ? 'current' : reached,
          };
        })}
      />
    </nav>
  );
}
