import type { ProductionOrder, ProductionOrderLine } from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { LineHeadings } from './line-headings';
import { Residue } from './residue';
import { TitledTable } from './titled-table';

const quantityKeys: readonly MessageKey[] = [
  'production.order.column.exact',
  'production.order.column.rounded',
  'production.order.column.lower',
  'production.order.column.upper',
];

function PreviewRow({ line }: { line: ProductionOrderLine }) {
  return (
    <tr>
      <td className="lq-qty">{line.lineNo}</td>
      <td>{itemText(line.item, line.variant)}</td>
      <td>{textOrDash(line.stage)}</td>
      <td className="lq-qty">{quantityText(line.exact)}</td>
      <td className="lq-qty">{quantityText(line.rounded)}</td>
      <td className="lq-qty">{quantityText(line.lowerLimit)}</td>
      <td className="lq-qty">{quantityText(line.upperLimit)}</td>
    </tr>
  );
}

/** The materials a draft would ask for if it were released now. */
export function OrderPreview({ order }: { order: ProductionOrder }) {
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.order.lines')}
      headings={<LineHeadings quantityKeys={quantityKeys} />}
      footer={
        <>
          <p className="lq-field-hint">{t('production.order.preview')}</p>
          <Residue order={order} />
        </>
      }
    >
      {order.lines.map((line) => (
        <PreviewRow key={line.lineNo} line={line} />
      ))}
    </TitledTable>
  );
}
