import type { ProductionOrder } from '@loomtiq/contracts';
import {
  DataText,
  FieldCard,
  MessageText,
  PickRow,
  StepList,
  useMobileUi,
  type Step,
} from '@loomtiq/mobile-ui';
import { quantityText } from '../lookup/quantity-text';
import { itemText } from '../lookup/unit-lines';
import { stockText } from '../production/order-stock';
import {
  lineOf,
  quantityToGo,
  stepStates,
  type DispenseWork,
  type StockChoice,
  type StockChoices,
} from './dispense-steps';
import type { LastDispensing } from './dispensing-task';

/** What was dispensed last, shown above the next one. */
export function DoneCard({ last }: { last: LastDispensing | undefined }) {
  if (last === undefined) return null;
  const { command, work } = last.sent;
  const wasAlreadySaved = last.result === undefined;
  return (
    <FieldCard tone={wasAlreadySaved ? 'warning' : 'ok'}>
      {wasAlreadySaved && <MessageText messageKey="floor.send.alreadySaved" />}
      <MessageText
        messageKey="production.dispense.done"
        values={{
          quantity: quantityText(command.quantity),
          item: work.choice?.stock.item.code ?? '',
        }}
      />
    </FieldCard>
  );
}

/** The line that takes the stock, with what it still asks for and its limits, and the stock itself. */
function LineCard({ order, choice }: { order: ProductionOrder; choice: StockChoice }) {
  const line = lineOf(order, choice.lineId);
  if (line === undefined) return null;
  const toGo = quantityToGo(line);
  const { lineNo, lowerLimit, upperLimit } = line;
  return (
    <FieldCard tone="accent">
      <MessageText
        messageKey="production.dispense.line"
        values={{ line: lineNo, item: itemText(line.item, line.variant) }}
      />
      {toGo !== undefined && (
        <MessageText
          messageKey="production.dispense.toGo"
          values={{ quantity: quantityText(toGo) }}
        />
      )}
      {lowerLimit !== null && upperLimit !== null && (
        <MessageText
          messageKey="production.dispense.limits"
          values={{ lower: quantityText(lowerLimit), upper: quantityText(upperLimit) }}
          variant="support"
        />
      )}
      <DataText text={stockText(choice.stock)} />
    </FieldCard>
  );
}

/** The stock a scan found in several places or for several lines, for the operator to pick from. */
function ChoiceCard({
  order,
  scanned,
  onChoose,
}: {
  order: ProductionOrder;
  scanned: StockChoices;
  onChoose: (choice: StockChoice) => void;
}) {
  const { t } = useMobileUi();
  return (
    <FieldCard tone="warning">
      <MessageText messageKey="production.dispense.chooseStock" />
      {scanned.choices.map((choice) => (
        <PickRow
          key={`${choice.lineId}/${choice.stock.stockKeyId}`}
          text={stockText(choice.stock)}
          supportText={t('production.dispense.line', {
            line: lineOf(order, choice.lineId)?.lineNo ?? '',
            item: itemText(choice.stock.item, choice.stock.variant),
          })}
          onPress={() => onChoose(choice)}
        />
      ))}
    </FieldCard>
  );
}

/** The line the scanned stock is for, once one is chosen. */
export function StockCard({
  work: { order, scanned, choice },
  onChoose,
}: {
  work: DispenseWork;
  onChoose: (choice: StockChoice) => void;
}) {
  if (order === undefined) return null;
  if (choice !== undefined) return <LineCard order={order} choice={choice} />;
  return scanned === undefined ? null : (
    <ChoiceCard order={order} scanned={scanned} onChoose={onChoose} />
  );
}

export function StepsCard({ work }: { work: DispenseWork }) {
  const states = stepStates(work);
  const steps: Step[] = [
    { labelKey: 'production.dispense.scanOrder', state: states.scanOrder },
    { labelKey: 'production.dispense.scanLot', state: states.scanLot },
    { labelKey: 'production.dispense.confirm', state: states.confirm },
  ];
  return (
    <FieldCard>
      <StepList steps={steps} />
    </FieldCard>
  );
}
