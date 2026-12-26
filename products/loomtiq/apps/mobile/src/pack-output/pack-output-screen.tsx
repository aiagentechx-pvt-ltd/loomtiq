import type { MessageKey } from '@loomtiq/i18n';
import type { ScreenProps } from '../navigation/routes';
import { OrderTaskScreen } from '../production/order-task-screen';
import { useOrderTask } from '../production/use-order-task';
import { DoneCard, OutputEntry, ScannedCard, StepsCard } from './pack-cards';
import { currentStep, entryOf, packedOutputs, withEntry } from './pack-steps';
import { packingTask, preparePacking } from './packing-task';

/** Packing at a production order: scan the order, the lot and the place, count the pieces, send. */
export function PackOutputScreen(props: ScreenProps) {
  const { connection, person } = props;
  const task = useOrderTask(packingTask, { connection, employeeCode: person.employeeCode });
  const { work, setWork } = task;
  const { order, bulk } = work;
  const isReady = currentStep(work) === 'confirm';
  const scanKey: MessageKey =
    bulk === undefined ? 'production.pack.scanLot' : 'production.pack.scanPlace';

  return (
    <OrderTaskScreen
      screen={props}
      task={task}
      titleKey="production.pack.title"
      scanKey={scanKey}
      sendKey="production.pack.confirm"
      isReady={isReady}
      onSend={(readDateNow) =>
        void task.confirm(readDateNow, (businessDate) => preparePacking(work, businessDate))
      }
      done={<DoneCard last={task.lastSaved} />}
    >
      <ScannedCard work={work} onChange={setWork} />
      <StepsCard work={work} />
      {isReady &&
        order !== undefined &&
        bulk !== undefined &&
        packedOutputs(order).map((output) => (
          <OutputEntry
            key={output.outputNo}
            output={output}
            entry={entryOf(work, output.outputNo)}
            usedUnit={bulk.onHand.unit}
            isLocked={task.sending || task.resend}
            onEnter={(changed) => setWork((now) => withEntry(now, output.outputNo, changed))}
          />
        ))}
    </OrderTaskScreen>
  );
}
