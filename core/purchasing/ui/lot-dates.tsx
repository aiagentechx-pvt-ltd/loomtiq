import { useId } from 'react';
import { PlainDateField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { rowName, type LineCellProps } from './receiving-line-cells';
import { hasLotDatesInOrder } from './receiving-draft';
import { rowKeyOf } from './receiving-lots';

/** The lot's dates, for a line whose item is tracked by lot. They belong to a lot, so they wait for its code. */
export function LotDates({ line, onChange }: LineCellProps) {
  const t = useMessages();
  const hintId = useId();
  const hasLotCode = line.lotCode.trim() !== '';
  return (
    <div
      role="group"
      className="lq-form-grid"
      aria-label={t('purchasing.receiving.lotDatesFor', { row: rowName(line, t) })}
      aria-describedby={hasLotCode ? undefined : hintId}
    >
      {hasLotCode ? null : (
        <p id={hintId} className="lq-field-hint">
          {t('purchasing.receiving.lotDatesNeedLot')}
        </p>
      )}
      <PlainDateField
        labelKey="purchasing.receiving.manufactureDate"
        name={`manufactureDate-${rowKeyOf(line)}`}
        value={line.manufactureDate ?? undefined}
        disabled={!hasLotCode}
        onChange={(manufactureDate) => onChange({ ...line, manufactureDate })}
      />
      <PlainDateField
        labelKey="purchasing.receiving.expiryDate"
        name={`expiryDate-${rowKeyOf(line)}`}
        value={line.expiryDate ?? undefined}
        disabled={!hasLotCode}
        error={
          hasLotDatesInOrder(line) ? undefined : t('purchasing.receiving.expiryBeforeManufacture')
        }
        onChange={(expiryDate) => onChange({ ...line, expiryDate })}
      />
    </div>
  );
}
