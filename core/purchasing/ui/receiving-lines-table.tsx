import { Fragment, type ReactNode } from 'react';
import { PlanTableCard, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { LotDates } from './lot-dates';
import {
  ActionsCell,
  CountedCell,
  DifferenceCell,
  ExpectedCell,
  ItemCell,
  LineDetail,
  LocationCell,
  LotCell,
  PoLineCell,
  ProgressCell,
} from './receiving-line-cells';
import type { ReceivingLineState } from './receiving-line';

const columns = [
  { word: 'purchasing.receiving.column.poLine' },
  { word: 'purchasing.receiving.column.item' },
  { word: 'purchasing.receiving.column.variant' },
  { word: 'purchasing.receiving.lot' },
  { word: 'purchasing.receiving.expected', numeric: true },
  { word: 'purchasing.receiving.counted', numeric: true },
  { word: 'purchasing.receiving.location' },
  { word: 'purchasing.receiving.difference', numeric: true },
  { word: 'purchasing.receiving.column.progress' },
  { word: 'purchasing.receiving.column.actions' },
] as const satisfies readonly { word: MessageKey; numeric?: true }[];

export interface ReceivingLinesTableProps {
  lines: readonly ReceivingLineState[];
  locations: readonly { id: string; code: string }[];
  expandedLineId: string | null;
  onExpand: (purchaseOrderLineId: string) => void;
  onChange: (next: ReceivingLineState) => void;
  onAddDiscrepancy: (purchaseOrderLineId: string) => void;
}

/** What belongs to a line and needs the width of the table, under the line's own row. */
function WholeRow({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns.length}>{children}</td>
    </tr>
  );
}

function ReceivingLineRow(
  props: Omit<ReceivingLinesTableProps, 'lines' | 'expandedLineId'> & {
    line: ReceivingLineState;
    expanded: boolean;
  },
) {
  const { line, onChange } = props;
  const hasDetail = props.expanded || line.discrepancies.length > 0;
  return (
    <Fragment>
      <tr>
        <td>
          <PoLineCell line={line} />
        </td>
        <td>
          <ItemCell line={line} />
        </td>
        <td>{textOrDash(line.variantLabel)}</td>
        <td>
          <LotCell line={line} onChange={onChange} />
        </td>
        <td className="lq-qty">
          <ExpectedCell line={line} />
        </td>
        <td className="lq-qty">
          <CountedCell line={line} onChange={onChange} />
        </td>
        <td>
          <LocationCell line={line} locations={props.locations} onChange={onChange} />
        </td>
        <td className="lq-qty">
          <DifferenceCell line={line} />
        </td>
        <td>
          <ProgressCell line={line} />
        </td>
        <td>
          <ActionsCell
            expanded={props.expanded}
            onExpand={() => props.onExpand(line.purchaseOrderLineId)}
            onAddDiscrepancy={() => props.onAddDiscrepancy(line.purchaseOrderLineId)}
          />
        </td>
      </tr>
      {line.trackedByLot ? (
        <WholeRow>
          <LotDates line={line} onChange={onChange} />
        </WholeRow>
      ) : null}
      {hasDetail ? (
        <WholeRow>
          <LineDetail line={line} expanded={props.expanded} />
        </WholeRow>
      ) : null}
    </Fragment>
  );
}

/** The receipt's lines by purchase order line: counts, lot, location, difference and progress. */
export function ReceivingLinesTable({ lines, expandedLineId, ...rest }: ReceivingLinesTableProps) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('purchasing.receiving.byPurchaseOrderLine')}>
      <table className="lq-plan-table" aria-label={t('purchasing.receiving.lines')}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.word}
                scope="col"
                className={'numeric' in column ? 'lq-qty' : undefined}
              >
                {t(column.word)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <ReceivingLineRow
              key={line.purchaseOrderLineId}
              line={line}
              expanded={expandedLineId === line.purchaseOrderLineId}
              {...rest}
            />
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}
