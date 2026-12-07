import type { WorklistRow } from '@loomtiq/contracts';
import { formatPlainDate, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RequestChips } from './request-chips';

export interface WorklistCardProps {
  row: WorklistRow;
  onOpenRequest: (row: WorklistRow) => void;
}

/** One request, with what the inspector needs to pick the next one. A missing value is left out. */
export function WorklistCard({ row, onOpenRequest }: WorklistCardProps) {
  const t = useMessages();
  const inspectorName = row.state === 'in_progress' ? row.inspector?.name : undefined;
  return (
    <article className="lq-kanban-card">
      <div>
        <button
          type="button"
          className="lq-code-link"
          onClick={() => {
            onOpenRequest(row);
          }}
        >
          {row.number}
        </button>{' '}
        <RequestChips row={row} />
      </div>
      <span>{t(`quality.kind.${row.kind}`)}</span>
      <span>
        {row.item.code} {row.item.name}
      </span>
      <span>
        {row.lot.code} {quantityText(row.lot.quantity)}
      </span>
      {row.supplier === null ? null : <span>{row.supplier.name}</span>}
      {row.dueDate === null ? null : (
        <span>
          {t('quality.column.dueDate')} {formatPlainDate(row.dueDate)}
        </span>
      )}
      {inspectorName === undefined ? null : (
        <span>
          {t('quality.column.inspector')} {inspectorName}
        </span>
      )}
    </article>
  );
}
