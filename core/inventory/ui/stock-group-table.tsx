import type { StockGroup, StockLine } from '@loomtiq/contracts';
import { quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StateLabels } from './state-chip';
import { StockTable } from './stock-table';

const GROUP_SEPARATOR = ' · ';

export function groupName(group: StockGroup): string {
  if (group.groupBy === 'place') {
    return group.location.code;
  }
  if (group.lot === null) {
    return group.item.code;
  }
  return `${group.item.code}${GROUP_SEPARATOR}${group.lot.code}`;
}

function groupKey(group: StockGroup): string {
  if (group.groupBy === 'place') {
    return group.location.id;
  }
  return `${group.item.id}:${group.lot?.id ?? ''}`;
}

function quantitiesText(group: StockGroup): string {
  return group.quantities.map((quantity) => quantityText(quantity)).join(GROUP_SEPARATOR);
}

export interface StockGroupTableProps {
  groups: readonly StockGroup[];
  openKey: string | null;
  lines: readonly StockLine[];
  labels: StateLabels;
  selectedStockKeyId: string | null;
  onOpenGroup: (key: string) => void;
  onOpenLine: (stockKeyId: string) => void;
}

export function keyOfGroup(group: StockGroup): string {
  return groupKey(group);
}

/** Groups of stock. Opening one shows the lines the server holds for it. */
export function StockGroupTable({
  groups,
  openKey,
  lines,
  labels,
  selectedStockKeyId,
  onOpenGroup,
  onOpenLine,
}: StockGroupTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.stock.groups')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.stock.groupBy.label')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.column.onHand')}
          </th>
          <th scope="col">{t('inventory.stock.group.lineCount')}</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => {
          const key = groupKey(group);
          const name = groupName(group);
          const lineWord =
            group.stockLineCount === 1
              ? t('inventory.stock.group.lines.one')
              : t('inventory.stock.group.lines', { count: group.stockLineCount });
          return (
            <GroupRows
              key={key}
              name={name}
              quantities={quantitiesText(group)}
              lineWord={lineWord}
              open={openKey === key}
              lines={lines}
              labels={labels}
              selectedStockKeyId={selectedStockKeyId}
              onOpen={() => {
                onOpenGroup(key);
              }}
              onOpenLine={onOpenLine}
            />
          );
        })}
      </tbody>
    </table>
  );
}

function GroupRows({
  name,
  quantities,
  lineWord,
  open,
  lines,
  labels,
  selectedStockKeyId,
  onOpen,
  onOpenLine,
}: {
  name: string;
  quantities: string;
  lineWord: string;
  open: boolean;
  lines: readonly StockLine[];
  labels: StateLabels;
  selectedStockKeyId: string | null;
  onOpen: () => void;
  onOpenLine: (stockKeyId: string) => void;
}) {
  return (
    <>
      <tr>
        <td>
          <button type="button" className="lq-code-link" aria-expanded={open} onClick={onOpen}>
            {name}
          </button>
        </td>
        <td className="lq-qty">{quantities}</td>
        <td>{lineWord}</td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={3}>
            <StockTable
              rows={lines}
              labels={labels}
              selectedStockKeyId={selectedStockKeyId}
              onOpen={onOpenLine}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}
