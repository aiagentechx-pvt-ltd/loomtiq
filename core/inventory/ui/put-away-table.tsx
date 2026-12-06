import type { StockLine } from '@loomtiq/contracts';
import { Checkbox, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface PutAwayTableProps {
  rows: readonly StockLine[];
  /** Null hides the pick column: the user may look but not move. */
  selected: ReadonlySet<string> | null;
  onToggle: (stockKeyId: string) => void;
}

export function PutAwayTable({ rows, selected, onToggle }: PutAwayTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.putAway.table')}>
      <thead>
        <tr>
          {selected === null ? null : (
            <th scope="col">{t('inventory.putAway.column.pick')}</th>
          )}
          <th scope="col">{t('inventory.column.item')}</th>
          <th scope="col">{t('inventory.column.lot')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.column.onHand')}
          </th>
          <th scope="col">{t('inventory.column.location')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((line) => (
          <tr key={line.stockKeyId}>
            {selected === null ? null : (
              <td>
                <Checkbox
                  aria-label={t('inventory.putAway.select', { item: line.item.code, lot: textOrDash(line.lot?.code) })}
                  checked={selected.has(line.stockKeyId)}
                  onChange={() => {
                    onToggle(line.stockKeyId);
                  }}
                />
              </td>
            )}
            <td>
              {line.item.code} {line.item.name}
            </td>
            <td>{textOrDash(line.lot?.code)}</td>
            <td className="lq-qty">{quantityText(line.onHand)}</td>
            <td>{line.location.code}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
