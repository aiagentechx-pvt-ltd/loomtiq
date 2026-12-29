import type { StockGroup, StockLine } from '@loomtiq/contracts';
import {
  ErrorState,
  Glyph,
  LoadingState,
  LoadMore,
  quantityText,
  type PagedState,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { StateChip, type StateLabels } from './state-chip';
import { StockLineRow, StockTableHead } from './stock-table';

const GROUP_SEPARATOR = ' · ';
const STOCK_COLUMN_COUNT = 8;

function groupName(group: StockGroup): string {
  if (group.groupBy === 'place') {
    return group.location.code;
  }
  if (group.lot === null) {
    return group.item.code;
  }
  return `${group.item.code}${GROUP_SEPARATOR}${group.lot.code}`;
}

export function keyOfGroup(group: StockGroup): string {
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

/** The lines of the open group, read one page at a time. */
export interface OpenGroupLines {
  state: PagedState<StockLine>;
  onLoadMore: () => void;
  onRetry: () => void;
}

interface LineChoice {
  labels: StateLabels;
  selectedStockKeyId: string | null;
  onOpenLine: (stockKeyId: string) => void;
}

export interface StockGroupTableProps extends LineChoice {
  groups: readonly StockGroup[];
  openKey: string | null;
  openLines: OpenGroupLines;
  onToggleGroup: (key: string) => void;
}

/** Groups of stock in the stock table. Opening one shows its lines under the group row. */
export function StockGroupTable({
  groups,
  openKey,
  openLines,
  onToggleGroup,
  ...lineChoice
}: StockGroupTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.title')}>
      <StockTableHead />
      <tbody>
        {groups.map((group) => {
          const key = keyOfGroup(group);
          return (
            <GroupRows
              key={key}
              group={group}
              openLines={openKey === key ? openLines : null}
              onToggle={() => {
                onToggleGroup(key);
              }}
              {...lineChoice}
            />
          );
        })}
      </tbody>
    </table>
  );
}

function GroupRows({
  group,
  openLines,
  onToggle,
  ...lineChoice
}: LineChoice & {
  group: StockGroup;
  /** Null while the group is closed. */
  openLines: OpenGroupLines | null;
  onToggle: () => void;
}) {
  return (
    <>
      <GroupHeader
        group={group}
        openLines={openLines}
        labels={lineChoice.labels}
        onToggle={onToggle}
      />
      {openLines === null ? null : <GroupLineRows {...openLines} {...lineChoice} />}
    </>
  );
}

function GroupLineRows({
  state,
  onLoadMore,
  onRetry,
  labels,
  selectedStockKeyId,
  onOpenLine,
}: OpenGroupLines & LineChoice) {
  if (state.kind !== 'ready') {
    return (
      <tr>
        <td colSpan={STOCK_COLUMN_COUNT}>
          {state.kind === 'loading' ? (
            <LoadingState />
          ) : (
            <ErrorState titleKey="inventory.error.load" onRetry={onRetry} />
          )}
        </td>
      </tr>
    );
  }
  return (
    <>
      {state.rows.map((line) => (
        <StockLineRow
          key={line.stockKeyId}
          line={line}
          labels={labels}
          selected={line.stockKeyId === selectedStockKeyId}
          onOpen={onOpenLine}
        />
      ))}
      {state.nextPageToken === null ? null : (
        <tr>
          <td colSpan={STOCK_COLUMN_COUNT}>
            <LoadMore
              nextPageToken={state.nextPageToken}
              isLoadingMore={state.isLoadingMore}
              hasFailed={state.hasLoadMoreFailed}
              onLoadMore={onLoadMore}
            />
          </td>
        </tr>
      )}
    </>
  );
}

/** How many lines of the group are in each state. Nothing until every line is read: a part would mislead. */
function StateCounts({ state, labels }: { state: PagedState<StockLine>; labels: StateLabels }) {
  if (state.kind !== 'ready' || state.nextPageToken !== null) {
    return null;
  }
  return (
    <>
      {stateCounts(state.rows).map(({ stateKey, count }) => (
        <span key={stateKey}>
          <StateChip stateKey={stateKey} labels={labels} /> {count}
        </span>
      ))}
    </>
  );
}

function GroupHeader({
  group,
  openLines,
  labels,
  onToggle,
}: {
  group: StockGroup;
  openLines: OpenGroupLines | null;
  labels: StateLabels;
  onToggle: () => void;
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
        <div className="lq-actions">
          <button
            type="button"
            className="lq-grid-row-toggle"
            aria-expanded={openLines !== null}
            aria-label={t('inventory.stock.group.open', { name })}
            onClick={onToggle}
          >
            <Glyph name="chevron-right" />
          </button>
          <span>{name}</span>
          <span>{lineWord}</span>
          <span>{quantitiesText(group)}</span>
          {openLines === null ? null : <StateCounts state={openLines.state} labels={labels} />}
        </div>
      </td>
    </tr>
  );
}
