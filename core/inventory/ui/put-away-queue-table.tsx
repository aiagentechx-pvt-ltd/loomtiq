import type { PutAwayBucket, PutAwayQueueRow } from '@loomtiq/contracts';
import { Checkbox, quantityText, StatusChip, textOrDash, type ChipTone } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface PutAwayQueueTableProps {
  rows: readonly PutAwayQueueRow[];
  /** The row keys picked. Null hides the Pick column: the user may look but not move. */
  selected: ReadonlySet<string> | null;
  /** Without the whole-unit command, a pallet cannot be picked; loose lines still can. */
  canPickUnits: boolean;
  onToggle: (rowKey: string) => void;
}

const statusOf = {
  released: { tone: 'neutral', labelKey: 'inventory.putAway.status.waiting' },
  to_inspection: { tone: 'info', labelKey: 'inventory.putAway.status.toInspection' },
  qc_hold: { tone: 'warning', labelKey: 'inventory.putAway.status.qcHold' },
} as const satisfies Record<PutAwayBucket, { tone: ChipTone; labelKey: string }>;

type Translate = ReturnType<typeof useMessages>;

/** The units inside the outermost unit; the row's `unitCount` counts the outermost itself. */
function unitsInside(row: PutAwayQueueRow, t: Translate): string | undefined {
  const count = row.kind === 'handling_unit' ? row.unitCount - 1 : 0;
  if (count === 0) {
    return undefined;
  }
  return t(count === 1 ? 'inventory.putAway.contentsUnitsOne' : 'inventory.putAway.contentsUnits', {
    count,
  });
}

/** One line: what the row holds first, and how many more entries it holds. */
function contentsLine(row: PutAwayQueueRow, t: Translate): string {
  const [first] = row.contents;
  const line = [
    row.kind === 'stock_line' && first ? quantityText(first.quantity) : unitsInside(row, t),
    first?.item.name,
    first?.lot?.code,
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
  const more = Math.max(row.contents.length - 1, 0) + row.contentsMore;
  return more > 0 ? `${line} ${t('inventory.putAway.contentsMore', { count: more })}` : line;
}

function ContentsCell({ row }: { row: PutAwayQueueRow }) {
  const t = useMessages();
  return <td>{contentsLine(row, t)}</td>;
}

function PalletCell({ row }: { row: PutAwayQueueRow }) {
  if (row.kind === 'stock_line') {
    return <td>{textOrDash(null)}</td>;
  }
  return (
    <td>
      <b>{row.handlingUnit.code}</b>
      <div>
        <small>{row.handlingUnit.typeKey}</small>
      </div>
    </td>
  );
}

/** What names the row's checkbox: the pallet, or the item and lot of a loose line, and the place. */
function pickName(row: PutAwayQueueRow): string {
  if (row.kind === 'handling_unit') {
    return [row.handlingUnit.code, row.location.code].join(' ');
  }
  const [content] = row.contents;
  return [content?.item.code, textOrDash(content?.lot?.code), row.location.code].join(' ');
}

function isPickable(row: PutAwayQueueRow, canPickUnits: boolean): boolean {
  return row.kind === 'stock_line' || canPickUnits;
}

function PickCell(props: {
  row: PutAwayQueueRow;
  selected: ReadonlySet<string>;
  canPickUnits: boolean;
  onToggle: (rowKey: string) => void;
}) {
  const t = useMessages();
  const { row } = props;
  if (!isPickable(row, props.canPickUnits)) {
    return <td />;
  }
  return (
    <td>
      <Checkbox
        aria-label={t('inventory.putAway.select', { name: pickName(row) })}
        checked={props.selected.has(row.rowKey)}
        onChange={() => {
          props.onToggle(row.rowKey);
        }}
      />
    </td>
  );
}

export function PutAwayQueueTable({
  rows,
  selected,
  canPickUnits,
  onToggle,
}: PutAwayQueueTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.putAway.table')}>
      <thead>
        <tr>
          {selected === null ? null : <th scope="col">{t('inventory.putAway.column.pick')}</th>}
          <th scope="col">{t('inventory.putAway.column.pallet')}</th>
          <th scope="col">{t('inventory.putAway.column.contents')}</th>
          <th scope="col">{t('inventory.putAway.column.suggestedBin')}</th>
          <th scope="col">{t('inventory.putAway.column.why')}</th>
          <th scope="col">{t('inventory.putAway.column.status')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.rowKey}
            aria-selected={
              selected !== null && isPickable(row, canPickUnits)
                ? selected.has(row.rowKey)
                : undefined
            }
          >
            {selected === null ? null : (
              <PickCell
                row={row}
                selected={selected}
                canPickUnits={canPickUnits}
                onToggle={onToggle}
              />
            )}
            <PalletCell row={row} />
            <ContentsCell row={row} />
            <td>{textOrDash(null)}</td>
            <td>{t('inventory.putAway.whyNone')}</td>
            <td>
              <StatusChip tone={statusOf[row.bucket].tone}>
                {t(statusOf[row.bucket].labelKey)}
              </StatusChip>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
