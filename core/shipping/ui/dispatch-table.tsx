import { formatPlainDate, StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { DispatchRow } from './dispatch-filter';
import type { DispatchStatus } from './shipping-api';

export const statusLooks = {
  ready: { tone: 'info', wordKey: 'shipping.status.ready' },
  shipped: { tone: 'success', wordKey: 'shipping.status.shipped' },
  cancelled: { tone: 'neutral', wordKey: 'shipping.status.cancelled' },
} as const satisfies Record<DispatchStatus, { tone: ChipTone; wordKey: MessageKey }>;

export interface DispatchTableProps {
  rows: readonly DispatchRow[];
  /** The row the detail card shows. */
  selectedId: string | null;
  onSelect: (dispatchId: string) => void;
  onOpen: (dispatchId: string) => void;
}

function DispatchHeaders() {
  const t = useMessages();
  return (
    <tr>
      <th scope="col">{t('shipping.column.number')}</th>
      <th scope="col">{t('shipping.column.date')}</th>
      <th scope="col">{t('shipping.column.customer')}</th>
      <th scope="col">{t('shipping.column.customerReference')}</th>
      <th scope="col">{t('shipping.column.vehicle')}</th>
      <th scope="col" className="lq-qty">
        {t('shipping.column.units')}
      </th>
      <th scope="col">{t('shipping.column.status')}</th>
    </tr>
  );
}

interface DispatchTableRowProps extends Pick<DispatchTableProps, 'onSelect' | 'onOpen'> {
  row: DispatchRow;
  isSelected: boolean;
}

function DispatchTableRow({ row, isSelected, onSelect, onOpen }: DispatchTableRowProps) {
  const t = useMessages();
  const look = statusLooks[row.status];
  return (
    <tr
      aria-selected={isSelected ? true : undefined}
      onClick={() => {
        onSelect(row.dispatchId);
      }}
    >
      <td>
        <button
          type="button"
          className="lq-code-link"
          // Tabbing to a number selects its row, so the detail card follows the keyboard too.
          onFocus={() => {
            onSelect(row.dispatchId);
          }}
          onClick={() => {
            onOpen(row.dispatchId);
          }}
        >
          {row.number}
        </button>
      </td>
      <td>{formatPlainDate(row.businessDate)}</td>
      <td>{row.customerName}</td>
      <td>{row.customerReference}</td>
      <td>{row.vehicleRef}</td>
      <td className="lq-qty">{row.unitCount}</td>
      <td>
        <StatusChip tone={look.tone} dot>
          {t(look.wordKey)}
        </StatusChip>
      </td>
    </tr>
  );
}

/** One row per dispatch; a click selects it and the number opens it. */
export function DispatchTable({ rows, selectedId, onSelect, onOpen }: DispatchTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('shipping.title')}>
      <thead>
        <DispatchHeaders />
      </thead>
      <tbody>
        {rows.map((row) => (
          <DispatchTableRow
            key={row.dispatchId}
            row={row}
            isSelected={row.dispatchId === selectedId}
            onSelect={onSelect}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}
