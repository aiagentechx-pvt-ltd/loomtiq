import type { AllocationBoardRow, CoverageKind } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import {
  Checkbox,
  formatPlainDate,
  quantityText,
  StackedMeter,
  type StackedMeterSegment,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface AllocationBoardTableProps {
  rows: readonly AllocationBoardRow[];
  selected: ReadonlySet<string>;
  onToggle: (requestLineId: string) => void;
  /** Where the issue screen for a request lives; the host owns routes. */
  issueHref: (materialRequestId: string) => string;
}

const WHOLE = 100;

/** Whole percent of the need, rounded down so the four parts never sum over 100. */
function percentOfNeed(part: string, need: string): number {
  const needed = parseDecimal(need);
  if (needed.isZero()) {
    return 0;
  }
  return parseDecimal(part).times(WHOLE).dividedBy(needed).floor().toNumber();
}

type Messages = ReturnType<typeof useMessages>;

function meterSegments(row: AllocationBoardRow, t: Messages): readonly StackedMeterSegment[] {
  const parts = [
    {
      tone: 'teal',
      words: t('inventory.allocation.meter.allocated', { quantity: quantityText(row.allocated) }),
      quantity: row.allocated,
    },
    {
      tone: 'blue',
      words: t('inventory.allocation.meter.available', {
        quantity: quantityText(row.availableToAllocate),
      }),
      quantity: row.availableToAllocate,
    },
    {
      tone: 'amber',
      words: t('inventory.allocation.meter.waiting', {
        quantity: quantityText(row.waitingOnInspection),
      }),
      quantity: row.waitingOnInspection,
    },
    {
      tone: 'rose',
      words: t('inventory.allocation.meter.gap', { quantity: quantityText(row.gap) }),
      quantity: row.gap,
    },
  ] as const;
  return parts
    .filter(({ quantity }) => !parseDecimal(quantity.value).isZero())
    .map(({ tone, words, quantity }) => ({
      tone,
      label: words,
      percent: percentOfNeed(quantity.value, row.need.value),
    }));
}

function statusWords(row: AllocationBoardRow, t: Messages): string {
  const words: Record<CoverageKind, string> = {
    allocated: t('inventory.allocation.status.allocated'),
    can_allocate: t('inventory.allocation.status.canAllocate', {
      quantity: quantityText(row.availableToAllocate),
    }),
    waiting_on_inspection: t('inventory.allocation.status.waiting'),
    short: t('inventory.allocation.status.short', { quantity: quantityText(row.gap) }),
  };
  return words[row.coverage];
}

function AllocationRow({
  row,
  selected,
  onToggle,
  issueHref,
}: { row: AllocationBoardRow } & Omit<AllocationBoardTableProps, 'rows' | 'selected'> & {
    selected: boolean;
  }) {
  const t = useMessages();
  const requestFor = row.forDocument ? `${row.number} · ${row.forDocument.code}` : row.number;
  return (
    <tr>
      <td>
        <Checkbox
          aria-label={t('inventory.allocation.select', {
            request: row.number,
            item: row.item.code,
          })}
          checked={selected}
          onChange={() => {
            onToggle(row.requestLineId);
          }}
        />
      </td>
      <td>{formatPlainDate(row.neededBy)}</td>
      <td>{requestFor}</td>
      <td>
        {row.item.code} {row.item.name}
      </td>
      <td className="lq-qty">{quantityText(row.need)}</td>
      <td>
        <StackedMeter segments={meterSegments(row, t)} />
      </td>
      <td>
        {statusWords(row, t)}
        {row.coverage === 'allocated' ? (
          <>
            {' '}
            <a className="lq-code-link" href={issueHref(row.materialRequestId)}>
              {t('inventory.allocation.issue')}
            </a>
          </>
        ) : null}
      </td>
    </tr>
  );
}

export function AllocationBoardTable({
  rows,
  selected,
  onToggle,
  issueHref,
}: AllocationBoardTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.allocation.title')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.allocation.column.pick')}</th>
          <th scope="col">{t('inventory.allocation.column.neededBy')}</th>
          <th scope="col">{t('inventory.allocation.column.request')}</th>
          <th scope="col">{t('inventory.column.item')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.allocation.column.need')}
          </th>
          <th scope="col">{t('inventory.allocation.column.coverage')}</th>
          <th scope="col">{t('inventory.allocation.column.status')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <AllocationRow
            key={row.requestLineId}
            row={row}
            selected={selected.has(row.requestLineId)}
            onToggle={onToggle}
            issueHref={issueHref}
          />
        ))}
      </tbody>
    </table>
  );
}
