import type { StockLine } from '@loomtiq/contracts';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { StateChip, type StateLabels } from './state-chip';

/** Shown between the lot and the handling unit of one line. */
const LOT_UNIT_SEPARATOR = ' · ';

function LotUnitCell({ line }: { line: StockLine }) {
  const { lot, handlingUnit } = line;
  if (lot === null && handlingUnit === null) {
    return <>{textOrDash(null)}</>;
  }
  return (
    <>
      {lot === null ? null : <span>{lot.code}</span>}
      {lot !== null && handlingUnit !== null ? LOT_UNIT_SEPARATOR : null}
      {handlingUnit === null ? null : <span>{handlingUnit.code}</span>}
    </>
  );
}

export interface StockTableProps {
  rows: readonly StockLine[];
  labels: StateLabels;
  /** The line shown in the card beside the table, if any. */
  selectedStockKeyId: string | null;
  onOpen: (stockKeyId: string) => void;
}

export function StockLineRow({
  line,
  labels,
  selected,
  onOpen,
}: {
  line: StockLine;
  labels: StateLabels;
  selected: boolean;
  onOpen: (stockKeyId: string) => void;
}) {
  const { formatDateTime } = useBranchClock();
  return (
    <tr aria-selected={selected ? true : undefined}>
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={() => {
            onOpen(line.stockKeyId);
          }}
        >
          {line.item.code}
        </button>{' '}
        {line.item.name}
      </td>
      <td>
        <LotUnitCell line={line} />
      </td>
      <td>{textOrDash(line.variant?.code)}</td>
      <td className="lq-qty">{quantityText(line.onHand)}</td>
      <td>{line.location.code}</td>
      <td>
        <StateChip stateKey={line.stateKey} labels={labels} />
      </td>
      <td className="lq-qty">{quantityText(line.reserved)}</td>
      <td>{formatDateTime(line.lastMovementAt)}</td>
    </tr>
  );
}

/** The column heads of the stock table, with and without groups. */
export function StockTableHead() {
  const t = useMessages();
  return (
    <thead>
      <tr>
        <th scope="col">{t('inventory.column.item')}</th>
        <th scope="col">{t('inventory.stock.column.lotUnit')}</th>
        <th scope="col">{t('inventory.column.variant')}</th>
        <th scope="col" className="lq-qty">
          {t('inventory.column.onHand')}
        </th>
        <th scope="col">{t('inventory.column.location')}</th>
        <th scope="col">{t('inventory.column.state')}</th>
        <th scope="col" className="lq-qty">
          {t('inventory.stock.column.reserved')}
        </th>
        <th scope="col">{t('inventory.column.lastMovement')}</th>
      </tr>
    </thead>
  );
}

export function StockTable({ rows, labels, selectedStockKeyId, onOpen }: StockTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.title')}>
      <StockTableHead />
      <tbody>
        {rows.map((line) => (
          <StockLineRow
            key={line.stockKeyId}
            line={line}
            labels={labels}
            selected={line.stockKeyId === selectedStockKeyId}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}
