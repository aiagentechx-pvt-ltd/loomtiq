import type { WorklistRow } from '@loomtiq/contracts';
import {
  FormSection,
  formatPlainDate,
  quantityText,
  ReadOnlyField,
  StatusChip,
  textOrDash,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RequestChips } from './request-chips';

/** What is being inspected. Quantities are shown as received, never as a JavaScript number. */
export function RequestSummary({ row }: { row: WorklistRow }) {
  const t = useMessages();
  const supplier =
    row.supplier === null ? null : `${row.supplier.code} ${row.supplier.name}`;
  return (
    <FormSection titleKey="quality.disposition.summary">
      <ReadOnlyField labelKey="quality.column.request" value={row.number} />
      <ReadOnlyField
        labelKey="quality.column.item"
        value={`${row.item.code} ${row.item.name}`}
      />
      <ReadOnlyField labelKey="quality.column.supplier" value={textOrDash(supplier)} />
      <ReadOnlyField
        labelKey="quality.column.lot"
        value={`${row.lot.code}, ${quantityText(row.lot.quantity)}`}
      />
      <ReadOnlyField
        labelKey="quality.column.dueDate"
        value={row.dueDate === null ? textOrDash(null) : formatPlainDate(row.dueDate)}
      />
      {row.place ? (
        <ReadOnlyField
          labelKey="quality.place.label"
          value={t('quality.place.at', { code: row.place.code, name: row.place.name })}
        />
      ) : null}
      <div className="lq-field-wide">
        <StatusChip tone="info">{t(`quality.state.${row.state}`)}</StatusChip>
        <RequestChips row={row} />
      </div>
    </FormSection>
  );
}
