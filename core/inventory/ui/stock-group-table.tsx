import type { StockGroup, StockLine } from '@loomtiq/contracts';
import { Glyph, LoadMore, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { StateChip, type StateLabels } from './state-chip';
import { StockLineRow } from './stock-table';

const GROUP_SEPARATOR = ' · ';
const STOCK_COLUMN_COUNT = 8;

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

function stateCounts(lines: readonly StockLine[]): { stateKey: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    counts.set(line.stateKey, (counts.get(line.stateKey) ?? 0) + 1);
  }
  return [...counts.entries()].map(([stateKey, count]) => ({ stateKey, count }));
}

export interface StockGroupTableProps {
  groups: readonly StockGroup[];
  openKey: string | null;
  lines: readonly StockLine[];
  labels: StateLabels;
  selectedStockKeyId: string | null;
  linePageToken: string | null;
  isLoadingMoreLines: boolean;
  lineLoadFailed: boolean;
  onOpenGroup: (key: string) => void;
  onOpenLine: (stockKeyId: string) => void;
  onLoadMoreLines: () => void;
}

export function keyOfGroup(group: StockGroup): string {
  return groupKey(group);
}

/** Groups of stock in the stock table. Opening one shows its lines under the group row. */
export function StockGroupTable({
  groups,
  openKey,
  lines,
  labels,
  selectedStockKeyId,
  linePageToken,
  isLoadingMoreLines,
  lineLoadFailed,
  onOpenGroup,
  onOpenLine,
  onLoadMoreLines,
}: StockGroupTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.title')}>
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
      <tbody>
        {groups.map((group) => {
          const key = groupKey(group);
          const open = openKey === key;
          return (
            <GroupRows
              key={key}
              group={group}
              open={open}
              lines={open ? lines : []}
              labels={labels}
              selectedStockKeyId={selectedStockKeyId}
              linePageToken={open ? linePageToken : null}
              isLoadingMoreLines={isLoadingMoreLines}
              lineLoadFailed={lineLoadFailed}
              onOpen={() => {
                onOpenGroup(key);
              }}
              onOpenLine={onOpenLine}
              onLoadMoreLines={onLoadMoreLines}
            />
          );
        })}
      </tbody>
    </table>
  );
}

function GroupRows({
  group,
  open,
  lines,
  labels,
  selectedStockKeyId,
  linePageToken,
  isLoadingMoreLines,
  lineLoadFailed,
  onOpen,
  onOpenLine,
  onLoadMoreLines,
}: {
  group: StockGroup;
  open: boolean;
  lines: readonly StockLine[];
  labels: StateLabels;
  selectedStockKeyId: string | null;
  linePageToken: string | null;
  isLoadingMoreLines: boolean;
  lineLoadFailed: boolean;
  onOpen: () => void;
  onOpenLine: (stockKeyId: string) => void;
  onLoadMoreLines: () => void;
}) {
  return (
    <>
      <GroupHeader group={group} open={open} lines={lines} labels={labels} onOpen={onOpen} />
      {open
        ? lines.map((line) => (
            <StockLineRow
              key={line.stockKeyId}
              line={line}
              labels={labels}
              selected={line.stockKeyId === selectedStockKeyId}
              onOpen={onOpenLine}
            />
          ))
        : null}
      {open && linePageToken !== null ? (
        <tr>
          <td colSpan={STOCK_COLUMN_COUNT}>
            <LoadMore
              nextPageToken={linePageToken}
              isLoadingMore={isLoadingMoreLines}
              hasFailed={lineLoadFailed}
              onLoadMore={onLoadMoreLines}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function GroupHeader({
  group,
  open,
  lines,
  labels,
  onOpen,
}: {
  group: StockGroup;
  open: boolean;
  lines: readonly StockLine[];
  labels: StateLabels;
  onOpen: () => void;
}) {
  const t = useMessages();
  const name = groupName(group);
  const lineWord =
    group.stockLineCount === 1
      ? t('inventory.stock.group.lines.one')
      : t('inventory.stock.group.lines', { count: group.stockLineCount });
  return (
    <tr>
      <td colSpan={STOCK_COLUMN_COUNT}>
        <button
          type="button"
          className="lq-code-link"
          aria-expanded={open}
          aria-label={t('inventory.stock.group.open', { name })}
          onClick={onOpen}
        >
          <Glyph name="chevron-right" />
        </button>{' '}
        {name} {lineWord} {quantitiesText(group)}{' '}
        {stateCounts(lines).map((entry) => (
          <span key={entry.stateKey}>
            <StateChip stateKey={entry.stateKey} labels={labels} /> {entry.count}
          </span>
        ))}
      </td>
    </tr>
  );
}
