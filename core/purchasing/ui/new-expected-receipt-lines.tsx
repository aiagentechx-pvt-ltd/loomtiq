import { useId } from 'react';
import type { OpenOrderLine } from '@loomtiq/contracts';
import {
  Checkbox,
  Code,
  EmptyState,
  formatPlainDate,
  Input,
  LoadingState,
  LoadMore,
  PlanTableCard,
  quantityText,
  textOrDash,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { NewExpectedReceiptForm } from './use-new-expected-receipt';

const columns = [
  { word: 'purchasing.newExpectedReceipt.column.use' },
  { word: 'purchasing.column.purchaseOrder' },
  { word: 'purchasing.newExpectedReceipt.column.line', numeric: true },
  { word: 'purchasing.newExpectedReceipt.column.item' },
  { word: 'purchasing.newExpectedReceipt.column.open', numeric: true },
  { word: 'purchasing.newExpectedReceipt.column.expected' },
  { word: 'purchasing.newExpectedReceipt.column.quantity', numeric: true },
] as const satisfies readonly { word: MessageKey; numeric?: true }[];

interface OrderLineRowProps {
  line: OpenOrderLine;
  /** What is typed for the line; undefined while it is not chosen. */
  typed: string | undefined;
  problem: string | undefined;
  form: NewExpectedReceiptForm;
}

function QuantityCell({ line, typed, problem, form }: OrderLineRowProps & { typed: string }) {
  const t = useMessages();
  const problemId = useId();
  const names = { order: line.purchaseOrder.number, line: line.lineNumber };
  return (
    <>
      <Input
        aria-label={t('purchasing.newExpectedReceipt.quantityOfLine', names)}
        aria-describedby={problem === undefined ? undefined : problemId}
        aria-invalid={problem !== undefined}
        status={problem === undefined ? '' : 'error'}
        value={typed}
        onChange={(next) => form.changeQuantity(line, next)}
      />
      {problem === undefined ? null : (
        <p id={problemId} className="lq-field-error" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function OrderLineRow(props: OrderLineRowProps) {
  const { line, typed, form } = props;
  const t = useMessages();
  const names = { order: line.purchaseOrder.number, line: line.lineNumber };
  return (
    <tr aria-selected={typed !== undefined}>
      <td>
        <Checkbox
          aria-label={t('purchasing.newExpectedReceipt.useLine', names)}
          checked={typed !== undefined}
          onChange={(isChosen) => (isChosen ? form.choose(line) : form.leaveOut(line))}
        />
      </td>
      <td>
        <strong>{line.purchaseOrder.number}</strong>
      </td>
      <td className="lq-qty">{line.lineNumber}</td>
      <td>
        <Code>{line.item.code}</Code> {line.item.name}
      </td>
      <td className="lq-qty">{quantityText(line.openQuantity)}</td>
      <td>{textOrDash(line.expectedDate && formatPlainDate(line.expectedDate))}</td>
      <td className="lq-qty">
        {typed === undefined ? null : <QuantityCell {...props} typed={typed} />}
      </td>
    </tr>
  );
}

function LinesTableHead() {
  const t = useMessages();
  return (
    <thead>
      <tr>
        {columns.map((column) => (
          <th key={column.word} scope="col" className={'numeric' in column ? 'lq-qty' : undefined}>
            {t(column.word)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** The chosen supplier's open order lines. A chosen line takes the quantity this receipt declares. */
export function OpenOrderLinesTable({ form }: { form: NewExpectedReceiptForm }) {
  const t = useMessages();
  const { state, loadMore } = form.lines;
  if (form.header.supplierId === '') {
    return (
      <EmptyState
        compact
        kind="nothing-yet"
        titleKey="purchasing.newExpectedReceipt.chooseSupplier"
      />
    );
  }
  if (state.kind !== 'ready') {
    return <LoadingState />;
  }
  if (state.rows.length === 0) {
    return (
      <EmptyState compact kind="nothing-yet" titleKey="purchasing.newExpectedReceipt.noLines" />
    );
  }
  return (
    <PlanTableCard
      label={t('purchasing.newExpectedReceipt.lines')}
      footer={
        state.nextPageToken === null ? undefined : (
          <LoadMore
            nextPageToken={state.nextPageToken}
            isLoadingMore={state.isLoadingMore}
            hasFailed={state.hasLoadMoreFailed}
            onLoadMore={loadMore}
          />
        )
      }
    >
      <table className="lq-plan-table" aria-label={t('purchasing.newExpectedReceipt.lines')}>
        <LinesTableHead />
        <tbody>
          {state.rows.map((line) => (
            <OrderLineRow
              key={line.purchaseOrderLineId}
              line={line}
              typed={form.quantities[line.purchaseOrderLineId]}
              problem={form.lineProblems[line.purchaseOrderLineId]}
              form={form}
            />
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}
