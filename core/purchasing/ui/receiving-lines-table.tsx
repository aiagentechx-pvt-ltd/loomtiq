import { Fragment, type ReactNode } from 'react';
import { PlanTableCard, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { claimableShort } from './claim-replacement-logic';
import { ClaimReplacements } from './claim-replacements';
import { LotDates } from './lot-dates';
import {
  CountedCell,
  DeclaredUnits,
  DifferenceCell,
  ExpectedCell,
  ItemCell,
  LineActions,
  LocationCell,
  LotCell,
  PoLineCell,
  ProgressCell,
} from './receiving-line-cells';
import type { ReceivingLineState } from './receiving-line';
import { RecordedDiscrepancies, useDiscrepancyRemoval } from './recorded-discrepancy-list';
import { countedOfOrderLine, lotsOfOrderLine, rowKeyOf } from './receiving-lots';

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
] as const satisfies readonly { word: MessageKey; numeric?: true }[];

export interface ReceivingLinesTableProps {
  lines: readonly ReceivingLineState[];
  locations: readonly { id: string; code: string }[];
  expandedRowKey: string | null;
  onExpand: (rowKey: string) => void;
  onChange: (next: ReceivingLineState) => void;
  onAddDiscrepancy: (rowKey: string) => void;
  onRemoveDiscrepancy: (rowKey: string, discrepancyIndex: number) => void;
  /** True while the draft is being saved, and once the goods receipt is confirmed. */
  discrepanciesLocked: boolean;
}

/** What belongs to a line and needs the width of the table, under the line's own row. */
function WholeRow({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns.length}>{children}</td>
    </tr>
  );
}

type ReceivingLineRowProps = Omit<ReceivingLinesTableProps, 'lines' | 'expandedRowKey'> & {
  line: ReceivingLineState;
  /** What is counted of the order line, over all its lots. */
  orderLineCounted: string;
  /** What can still be claimed as short of the order line; null while a count is no number. */
  claimable: string | null;
  expanded: boolean;
};

/** The line's own row, a cell for each column. */
function LineCells({
  line,
  locations,
  orderLineCounted,
  onChange,
}: Pick<ReceivingLineRowProps, 'line' | 'locations' | 'orderLineCounted' | 'onChange'>) {
  return (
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
        <LocationCell line={line} locations={locations} onChange={onChange} />
      </td>
      <td className="lq-qty">
        <DifferenceCell line={line} orderLineCounted={orderLineCounted} />
      </td>
      <td>
        <ProgressCell line={line} />
      </td>
    </tr>
  );
}

function ReceivingLineRow(props: ReceivingLineRowProps) {
  const { line, onChange } = props;
  const removal = useDiscrepancyRemoval(line, (discrepancyIndex) =>
    props.onRemoveDiscrepancy(rowKeyOf(line), discrepancyIndex),
  );
  const hasDetail = props.expanded || line.discrepancies.length > 0;
  return (
    <Fragment>
      <LineCells {...props} />
      <WholeRow>
        <LineActions
          groupRef={removal.actionsRef}
          line={line}
          expanded={props.expanded}
          onExpand={() => props.onExpand(rowKeyOf(line))}
          discrepanciesLocked={props.discrepanciesLocked}
          onAddDiscrepancy={() => props.onAddDiscrepancy(rowKeyOf(line))}
        />
      </WholeRow>
      {line.trackedByLot ? (
        <WholeRow>
          <LotDates line={line} onChange={onChange} />
        </WholeRow>
      ) : null}
      {line.openClaims.length > 0 || line.replacesClaims.length > 0 ? (
        <WholeRow>
          <ClaimReplacements line={line} claimable={props.claimable} onChange={onChange} />
        </WholeRow>
      ) : null}
      {hasDetail ? (
        <WholeRow>
          {props.expanded ? <DeclaredUnits line={line} /> : null}
          <RecordedDiscrepancies
            line={line}
            removalDisabled={props.discrepanciesLocked}
            onRemove={removal.ask}
          />
        </WholeRow>
      ) : null}
      {removal.dialog}
    </Fragment>
  );
}

/** The receipt's lines by purchase order line, a row for each lot: counts, lot, location, difference and progress. */
export function ReceivingLinesTable({ lines, expandedRowKey, ...rest }: ReceivingLinesTableProps) {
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
              key={rowKeyOf(line)}
              line={line}
              orderLineCounted={countedOfOrderLine(lines, line.purchaseOrderLineId)}
              claimable={claimableShort(lotsOfOrderLine(lines, line.purchaseOrderLineId))}
              expanded={expandedRowKey === rowKeyOf(line)}
              {...rest}
            />
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}
