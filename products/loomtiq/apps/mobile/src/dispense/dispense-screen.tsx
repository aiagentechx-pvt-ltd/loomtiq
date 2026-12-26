import { DataText, MessageText, TextField } from '@loomtiq/mobile-ui';
import { quantityText, unitText } from '../lookup/quantity-text';
import type { ScreenProps } from '../navigation/routes';
import { OrderTaskScreen, QUANTITY_LENGTH } from '../production/order-task-screen';
import { useOrderTask } from '../production/use-order-task';
import { DoneCard, StepsCard, StockCard } from './dispense-cards';
import { withChoice } from './dispense-steps';
import { dispensingTask, prepareDispensing } from './dispensing-task';

/** The quantity to dispense. While it is sent, or its answer is not known, it can only be read. */
function QuantityEntry({
  entered,
  isLocked,
  onEnter,
}: {
  entered: { value: string; unit: string };
  isLocked: boolean;
  onEnter: (value: string) => void;
}) {
  if (isLocked) return <DataText text={quantityText(entered)} />;
  return (
    <>
      <TextField
        labelKey="production.dispense.quantity"
        text={entered.value}
        onChangeText={onEnter}
        limit={QUANTITY_LENGTH}
      />
      <MessageText
        messageKey="production.dispense.enterIn"
        values={{ unit: unitText(entered.unit) }}
        variant="support"
      />
    </>
  );
}

/** Dispensing against a production order: scan the order, scan the lot, enter the quantity, send. */
export function DispenseScreen(props: ScreenProps) {
  const { connection, person } = props;
  const task = useOrderTask(dispensingTask, { connection, employeeCode: person.employeeCode });
  const { work, setWork } = task;
  const { choice } = work;

  return (
    <OrderTaskScreen
      screen={props}
      task={task}
      titleKey="production.dispense.title"
      scanKey="production.dispense.scanLot"
      sendKey="production.dispense.confirm"
      isReady={choice !== undefined}
      onSend={(readDateNow) =>
        void task.confirm(readDateNow, (businessDate) => prepareDispensing(work, businessDate))
      }
      done={<DoneCard last={task.lastSaved} />}
    >
      <StockCard work={work} onChoose={(chosen) => setWork((now) => withChoice(now, chosen))} />
      <StepsCard work={work} />
      {choice !== undefined && (
        <QuantityEntry
          entered={{ value: work.enteredQuantity, unit: choice.stock.onHand.unit }}
          isLocked={task.sending || task.resend}
          onEnter={(enteredQuantity) => setWork((now) => ({ ...now, enteredQuantity }))}
        />
      )}
    </OrderTaskScreen>
  );
}
