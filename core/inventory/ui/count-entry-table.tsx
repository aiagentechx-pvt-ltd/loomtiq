import type { StockCountSheet } from '@loomtiq/contracts';
import { Input, quantityText, StatusChip, textOrDash, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { CountQuantityProblem } from './use-record-counts';

type SheetLine = StockCountSheet['lines'][number];

const PAGE_SIZE = 100;

export interface CountEntryTableProps {
  lines: readonly SheetLine[];
  blind: boolean;
  /** Saved counts stay visible when the user cannot record, so review is not confused with drafts. */
  editable: boolean;
  quantityLocked: boolean;
  page: number;
  onPage: (page: number) => void;
  quantityOf: (line: SheetLine) => string;
  problemOf: (line: SheetLine) => CountQuantityProblem | null;
  onQuantity: (countLineId: string, text: string) => void;
}

function ProblemText({ problem }: { problem: CountQuantityProblem }) {
  const t = useMessages();
  if (problem === 'negative') {
    return (
      <p className="lq-field-error" role="alert">
        {t('inventory.stockCount.error.negative')}
      </p>
    );
  }
  return (
    <p className="lq-field-error" role="alert">
      {t('inventory.stockCount.error.notNumber')}
    </p>
  );
}

function CountRow({
  line,
  blind,
  editable,
  quantityLocked,
  quantityOf,
  problemOf,
  onQuantity,
}: Omit<CountEntryTableProps, 'lines' | 'page' | 'onPage'> & { line: SheetLine }) {
  const t = useMessages();
  const problem = problemOf(line);
  return (
    <tr>
      <td>{line.place.code}</td>
      <td>
        {line.item.code} {line.item.name}
      </td>
      <td>{textOrDash(line.variant?.code)}</td>
      <td>
        <StatusChip tone="neutral">{t(`inventory.status.${line.status}`)}</StatusChip>
      </td>
      {blind ? null : (
        <td className="lq-qty">{line.expected === null ? '—' : quantityText(line.expected)}</td>
      )}
      {editable ? (
        <td className="lq-qty">
          <Input
            aria-label={t('inventory.stockCount.quantity', {
              lineNo: line.lineNo,
              item: line.item.code,
              location: line.place.code,
              variant: line.variant?.code ?? '—',
              state: t(`inventory.status.${line.status}`),
            })}
            value={quantityOf(line)}
            disabled={quantityLocked}
            onChange={(text) => {
              onQuantity(line.countLineId, text);
            }}
          />{' '}
          <span>{unitSymbol(line.baseUnit)}</span>
          {problem === null ? null : <ProblemText problem={problem} />}
        </td>
      ) : (
        <td className="lq-qty">{line.counted === null ? '—' : quantityText(line.counted)}</td>
      )}
      <td>{line.countedBy?.name ?? '—'}</td>
    </tr>
  );
}

export function CountLinesPager({
  page,
  pageCount,
  from,
  shown,
  total,
  onPage,
}: {
  page: number;
  pageCount: number;
  from: number;
  shown: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const t = useMessages();
  if (pageCount <= 1) {
    return null;
  }
  return (
    <div className="lq-grid-pager">
      <span className="lq-grid-pager-range">
        {t('grid.range', { from: from + 1, to: from + shown, total })}
      </span>
      <button
        type="button"
        className="lq-grid-pager-step"
        aria-label={t('grid.previous')}
        disabled={page === 0}
        onClick={() => {
          onPage(page - 1);
        }}
      >
        {t('grid.previous')}
      </button>
      <button
        type="button"
        className="lq-grid-pager-step"
        aria-label={t('grid.next')}
        disabled={page >= pageCount - 1}
        onClick={() => {
          onPage(page + 1);
        }}
      >
        {t('grid.next')}
      </button>
    </div>
  );
}

/** Count lines with client paging at {@link PAGE_SIZE} rows; drafts stay in the parent across pages. */
export function CountEntryTable({ lines, page, onPage, ...choices }: CountEntryTableProps) {
  const t = useMessages();
  const pageCount = Math.max(1, Math.ceil(lines.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const from = current * PAGE_SIZE;
  const pageLines = lines.slice(from, from + PAGE_SIZE);

  return (
    <>
      <table className="lq-plan-table" aria-label={t('inventory.stockCount.table')}>
        <thead>
          <tr>
            <th scope="col">{t('inventory.column.location')}</th>
            <th scope="col">{t('inventory.column.item')}</th>
            <th scope="col">{t('inventory.stockCount.column.variant')}</th>
            <th scope="col">{t('inventory.stockCount.column.state')}</th>
            {choices.blind ? null : (
              <th scope="col" className="lq-qty">
                {t('inventory.stockCount.column.expected')}
              </th>
            )}
            <th scope="col" className="lq-qty">
              {t('inventory.stockCount.column.counted')}
            </th>
            <th scope="col">{t('inventory.stockCount.column.countedBy')}</th>
          </tr>
        </thead>
        <tbody>
          {pageLines.map((line) => (
            <CountRow key={line.countLineId} line={line} {...choices} />
          ))}
        </tbody>
      </table>
      <CountLinesPager
        page={current}
        pageCount={pageCount}
        from={from}
        shown={pageLines.length}
        total={lines.length}
        onPage={onPage}
      />
    </>
  );
}

export const countEntryPageSize = PAGE_SIZE;
