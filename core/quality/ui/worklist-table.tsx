import type { WorklistRow } from '@loomtiq/contracts';
import { formatPlainDate, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { RequestChips } from './request-chips';

export interface WorklistTableProps {
  rows: readonly WorklistRow[];
  onOpenRequest: (row: WorklistRow) => void;
}

function standardText(standard: WorklistRow['standard']): string {
  return standard === null ? textOrDash(null) : `${standard.name} v${standard.version}`;
}

export function WorklistTable({ rows, onOpenRequest }: WorklistTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('quality.title')}>
      <thead>
        <tr>
          <th scope="col">{t('quality.column.request')}</th>
          <th scope="col">{t('quality.column.kind')}</th>
          <th scope="col">{t('quality.column.item')}</th>
          <th scope="col">{t('quality.column.supplier')}</th>
          <th scope="col">{t('quality.column.lot')}</th>
          <th scope="col">{t('quality.column.dueDate')}</th>
          <th scope="col">{t('quality.column.flags')}</th>
          <th scope="col">{t('quality.column.standard')}</th>
          <th scope="col">{t('quality.column.inspector')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.requestId}>
            <td>
              <button
                type="button"
                className="lq-code-link"
                onClick={() => {
                  onOpenRequest(row);
                }}
              >
                {row.number}
              </button>
            </td>
            <td>{t(`quality.kind.${row.kind}`)}</td>
            <td>
              {row.item.code} {row.item.name}
            </td>
            <td>{textOrDash(row.supplier?.name)}</td>
            <td>
              {row.lot.code} {quantityText(row.lot.quantity)}
            </td>
            <td>{row.dueDate === null ? textOrDash(null) : formatPlainDate(row.dueDate)}</td>
            <td>
              <RequestChips row={row} />
            </td>
            <td>{standardText(row.standard)}</td>
            <td>{textOrDash(row.inspector?.name)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
