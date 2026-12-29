import type { ProductionOrder, ProductionOrderLine } from '@loomtiq/contracts';
import { Button, quantityText, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { LineHeadings } from './line-headings';
import { isLineEnded, lineStateOf, lineToneOf, takesOwnOutput } from './line-state';
import { takesNewLimit } from './order-steps';
import { Residue } from './residue';
import { TitledTable } from './titled-table';

const quantityKeys: readonly MessageKey[] = [
  'production.order.column.rounded',
  'production.order.column.lower',
  'production.order.column.upper',
  'production.order.column.dispensed',
];

interface OrderLineProps {
  line: ProductionOrderLine;
  order: ProductionOrder;
  /** Absent when the person may not accept a deviation on this order. */
  onAcceptDeviation?: (line: ProductionOrderLine) => void;
  /** Absent when the person may not finish a line of this order. */
  onFinish?: (line: ProductionOrderLine) => void;
}

/** What the person may do with a line that is not finished. */
function LineActions({ line, order, onAcceptDeviation, onFinish }: OrderLineProps) {
  const t = useMessages();
  const acceptDeviation = takesNewLimit(line, order) ? onAcceptDeviation : undefined;
  if (line.finished !== null || (acceptDeviation === undefined && onFinish === undefined)) {
    return null;
  }
  return (
    <div className="lq-actions">
      {acceptDeviation === undefined ? null : (
        <Button
          onClick={() => {
            acceptDeviation(line);
          }}
        >
          {t('production.order.deviation')}
        </Button>
      )}
      {onFinish === undefined ? null : (
        <Button
          onClick={() => {
            onFinish(line);
          }}
        >
          {t('production.dispense.finishLine')}
        </Button>
      )}
    </div>
  );
}

/** Within or beyond the limits, in words, with who accepted a deviation and who finished the line. */
function LineStateCell(props: OrderLineProps) {
  const { line, order } = props;
  const t = useMessages();
  const clock = useBranchClock();
  const { deviations, finished } = line;
  const state = lineStateOf(line, order);
  return (
    <>
      <StatusChip tone={lineToneOf(state, isLineEnded(line, order))}>
        {t(`production.order.line.${state}`)}
      </StatusChip>
      {deviations.map(({ side, by, at, reason }) => (
        <div key={side}>
          {t(`production.order.line.deviation.${side}`, {
            name: by.name,
            at: clock.formatDateTime(at),
            reason,
          })}
        </div>
      ))}
      {finished === null ? null : (
        <div>
          {t('production.order.line.finished', {
            name: finished.by.name,
            at: clock.formatDateTime(finished.at),
          })}
        </div>
      )}
      <LineActions {...props} />
    </>
  );
}

function VarianceRow(props: OrderLineProps) {
  const { line, order } = props;
  const t = useMessages();
  return (
    <tr>
      <td className="lq-qty">{line.lineNo}</td>
      <td>
        {itemText(line.item, line.variant)}
        {line.extraReasonCode === null ? null : (
          <>
            {' '}
            <StatusChip tone="info">{t('production.order.line.extra')}</StatusChip>
          </>
        )}
      </td>
      <td>{textOrDash(line.stage)}</td>
      <td className="lq-qty">{quantityText(line.rounded ?? line.exact)}</td>
      <td className="lq-qty">{quantityText(line.lowerLimit)}</td>
      <td className="lq-qty">{quantityText(line.upperLimit)}</td>
      <td className="lq-qty">
        {quantityText(takesOwnOutput(line, order) ? null : line.dispensed)}
      </td>
      <td>
        <LineStateCell {...props} />
      </td>
    </tr>
  );
}

/** The lines of a released order: what was dispensed against what may be. */
export function VarianceTable(props: Omit<OrderLineProps, 'line'>) {
  const { order } = props;
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.order.lines')}
      headings={
        <>
          <LineHeadings quantityKeys={quantityKeys} />
          <th scope="col">{t('production.order.column.state')}</th>
        </>
      }
      // An element that renders nothing would still draw the footer.
      footer={order.residue === null ? null : <Residue order={order} />}
    >
      {order.lines.map((line) => (
        <VarianceRow {...props} key={line.lineNo} line={line} />
      ))}
    </TitledTable>
  );
}
