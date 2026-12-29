import type { StockLine } from '@loomtiq/contracts';
import { QuantityField, quantityText, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ChosenStock, StockAction } from './stock-change-commands';

/** What the server says is available; held stock has no such figure and starts at what is on hand. */
export function startingQuantityOf(line: StockLine): string {
  return (line.availableToPromise ?? line.onHand).value;
}

export interface LooseQuantityProps {
  line: StockLine;
  quantity: string;
  isLocked: boolean;
  onChange: (quantity: string) => void;
}

/** The part of loose stock the person enters, with what is on hand and reserved below it. */
export function LooseQuantity({ line, quantity, isLocked, onChange }: LooseQuantityProps) {
  const t = useMessages();
  const { unit: unitCode } = line.onHand;
  return (
    <>
      <QuantityField
        labelKey="inventory.detail.quantity"
        name="quantity"
        required
        value={quantity}
        unitId={unitCode}
        units={[{ value: unitCode, label: unitSymbol(unitCode) }]}
        readOnly={isLocked}
        onChange={onChange}
      />
      <p className="lq-field-hint">
        {t('inventory.detail.quantityHint', {
          onHand: quantityText(line.onHand),
          reserved: quantityText(line.reserved),
        })}
      </p>
    </>
  );
}

export interface AmountToChangeProps {
  action: StockAction;
  stock: ChosenStock;
  quantity: string;
  isLocked: boolean;
  onChange: (quantity: string) => void;
}

/** What changes: everything in a handling unit, or the part of loose stock the person enters. */
export function AmountToChange({
  action,
  stock: { line, unit },
  quantity,
  isLocked,
  onChange,
}: AmountToChangeProps) {
  const t = useMessages();
  if (line.handlingUnit !== null) {
    const leftUnit = action === 'move' ? (unit?.parent ?? null) : null;
    return (
      <p className="lq-section-note">
        {t(`inventory.detail.${action}.wholeUnit`, { code: line.handlingUnit.code })}
        {leftUnit === null
          ? null
          : ` ${t('inventory.detail.move.leavesUnit', { code: leftUnit.code })}`}
      </p>
    );
  }
  return <LooseQuantity line={line} quantity={quantity} isLocked={isLocked} onChange={onChange} />;
}
