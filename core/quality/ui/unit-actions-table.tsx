import type { InspectionUnitView } from '@loomtiq/contracts';
import { Checkbox, quantityText, SectionCard } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { isFailedUnit } from './partial-release';
import { UnitVerdict } from './test-results-card';

export interface UnitActionsTableProps {
  units: readonly InspectionUnitView[];
  /** The stock keys now rejected, failed units included. */
  rejected: readonly string[];
  /** Turned off while a decision is on its way. */
  disabled: boolean;
  onToggle: (stockKeyId: string, isRejected: boolean) => void;
}

function UnitActionRow({
  unit,
  rejected,
  disabled,
  onToggle,
}: Omit<UnitActionsTableProps, 'units'> & { unit: InspectionUnitView }) {
  const t = useMessages();
  const { stockKeyId } = unit;
  // A failed unit is always rejected; a unit with no stock key cannot be named in the decision.
  const isLocked = isFailedUnit(unit) || stockKeyId === null;
  return (
    <tr>
      <td>
        <strong>{unit.label}</strong>
      </td>
      <td className="lq-qty">{quantityText(unit.quantity)}</td>
      <td>
        <UnitVerdict unit={unit} />
      </td>
      <td>
        <Checkbox
          aria-label={t('quality.disposition.partial.reject', { unit: unit.label })}
          checked={stockKeyId !== null && rejected.includes(stockKeyId)}
          disabled={disabled || isLocked}
          onChange={(isChecked) => {
            if (stockKeyId !== null) onToggle(stockKeyId, isChecked);
          }}
        />
      </td>
    </tr>
  );
}

const columnWords = [
  'quality.disposition.results.column.unit',
  'quality.disposition.results.column.quantity',
  'quality.disposition.results.column.result',
  'quality.disposition.partial.column.reject',
] as const;

const numericColumns: ReadonlySet<MessageKey> = new Set([
  'quality.disposition.results.column.quantity',
]);

/** A Reject box per sample unit: failed units are ticked and locked, the others are the inspector's call. */
export function UnitActionsTable({ units, ...rowProps }: UnitActionsTableProps) {
  const t = useMessages();
  return (
    <SectionCard variant="inset" title={t('quality.disposition.partial.title')}>
      <table className="lq-plan-table" aria-label={t('quality.disposition.partial.title')}>
        <thead>
          <tr>
            {columnWords.map((word) => (
              <th
                key={word}
                scope="col"
                className={numericColumns.has(word) ? 'lq-qty' : undefined}
              >
                {t(word)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {units.map((unit) => (
            <UnitActionRow key={unit.inspectionUnitId} unit={unit} {...rowProps} />
          ))}
        </tbody>
      </table>
      <p className="lq-field-hint">{t('quality.disposition.partial.locked')}</p>
    </SectionCard>
  );
}
