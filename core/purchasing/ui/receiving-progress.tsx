import { Steps } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ReceivingSession } from './receiving-session';
import { receivingStepOrder, receivingStepStates } from './receiving-steps';
import type { UnloadingTimer } from './use-unloading-timer';

/** The six receiving steps as pills, on the receiving page and on the review page. */
export function ReceivingProgress(props: {
  session: ReceivingSession;
  timer: UnloadingTimer;
  hasGateVisit: boolean;
  page: 'work' | 'review';
}) {
  const t = useMessages();
  const states = receivingStepStates({
    page: props.page,
    hasGateVisit: props.hasGateVisit,
    confirmedNumber: props.session.confirmedNumber,
    lines: props.session.lines,
    unloadingState: props.timer.unloading.state,
  });
  return (
    <nav aria-label={t('purchasing.receiving.step.label')}>
      <Steps
        look="pills"
        steps={receivingStepOrder.map((key) => ({
          key,
          label: t(`purchasing.receiving.step.${key}`),
          state: states[key],
        }))}
      />
    </nav>
  );
}
