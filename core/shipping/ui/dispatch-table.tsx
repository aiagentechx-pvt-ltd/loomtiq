import type { DispatchList } from '@loomtiq/contracts';
import { formatPlainDate, StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { DispatchStatus } from './shipping-api';

type DispatchRow = DispatchList['rows'][number];

const statusLooks = {
  ready: { tone: 'info', wordKey: 'shipping.status.ready' },
  shipped: { tone: 'success', wordKey: 'shipping.status.shipped' },
} as const satisfies Record<DispatchStatus, { tone: ChipTone; wordKey: MessageKey }>;

export interface DispatchTableProps {
  rows: readonly DispatchRow[];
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

function DispatchTableRow({ row, onOpen }: { row: DispatchRow; onOpen: (id: string) => void }) {
  const t = useMessages();
  const look = statusLooks[row.status];
  return (
    <tr>
      <td>
        <button
          type="button"
          className="lq-code-link"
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

/** One row per dispatch; the number opens it. */
export function DispatchTable({ rows, onOpen }: DispatchTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('shipping.title')}>
      <thead>
        <DispatchHeaders />
      </thead>
      <tbody>
        {rows.map((row) => (
          <DispatchTableRow key={row.dispatchId} row={row} onOpen={onOpen} />
        ))}
      </tbody>
    </table>
  );
}
