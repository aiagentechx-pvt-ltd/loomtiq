import type { ProductionOrder } from '@loomtiq/contracts';
import {
  BigReadout,
  DataText,
  FieldCard,
  MessageText,
  PickRow,
  StepList,
  useMobileUi,
  type Step,
} from '@loomtiq/mobile-ui';
import { quantityText } from '../lookup/quantity-text';
import { itemText, textParts } from '../lookup/unit-lines';
import {
  lineOf,
  quantityToGo,
  stepStates,
  type DispenseWork,
  type ScannedStock,
  type StockChoice,
} from './dispense-steps';
import type { LastDispensing } from './use-dispense';

const WORDS_SEPARATOR = ' · ';

/** What was dispensed last, shown above the next one. */
export function DoneCard({ last }: { last: LastDispensing | undefined }) {
  if (last === undefined) return null;
  const values = { quantity: quantityText(last.quantity), item: last.itemCode };
  return (
    <FieldCard tone={last.wasAlreadySaved ? 'warning' : 'ok'}>
      {last.wasAlreadySaved && <MessageText messageKey="floor.send.alreadySaved" />}
      <MessageText messageKey="production.dispense.done" values={values} />
    </FieldCard>
  );
}

function OrderCard({ order }: { order: ProductionOrder }) {
  return (
    <FieldCard labelKey="production.dispense.order">
      <BigReadout text={order.number ?? ''} />
      <DataText
        text={[itemText(order.item, order.variant), quantityText(order.quantity)].join(
          WORDS_SEPARATOR,
        )}
      />
    </FieldCard>
  );
}

/** Which lot, in which unit, at which place: what tells two choices apart. */
const stockText = ({ lot, handlingUnit, location, onHand }: StockChoice['stock']): string =>
  textParts(lot?.code, handlingUnit?.code, location.code, quantityText(onHand)).join(
    WORDS_SEPARATOR,
  );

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
  scanned: ScannedStock;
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

/** The order, and the line its stock is for once one is chosen. */
export function OrderWork({
  work: { order, scanned, choice },
  onChoose,
}: {
  work: DispenseWork;
  onChoose: (choice: StockChoice) => void;
}) {
  if (order === undefined) return null;
  return (
    <>
      <OrderCard order={order} />
      {choice !== undefined && <LineCard order={order} choice={choice} />}
      {scanned !== undefined && choice === undefined && (
        <ChoiceCard order={order} scanned={scanned} onChoose={onChoose} />
      )}
    </>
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
