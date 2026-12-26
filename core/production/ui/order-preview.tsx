import type { ProductionOrder, ProductionOrderLine } from '@loomtiq/contracts';
import { InlineAlert, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { TitledTable } from './titled-table';

const amountColumns: readonly MessageKey[] = [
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

/** What rounding left over. When it fits no line nothing is scaled, and the order cannot be released. */
function Residue({ order: { residue, lines } }: { order: ProductionOrder }) {
  const t = useMessages();
  if (residue === null) {
    return null;
  }
  const words = { quantity: quantityText(residue.quantity), line: residue.lineNo };
  return lines.length === 0 ? (
    <InlineAlert tone="warning" title={t('production.order.residue.doesNotFit', words)} />
  ) : (
    <p className="lq-field-hint">{t('production.order.residue', words)}</p>
  );
}

/** The materials a draft would ask for if it were released now. */
export function OrderPreview({ order }: { order: ProductionOrder }) {
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.order.lines')}
      headings={
        <>
          <th scope="col" className="lq-qty">
            {t('production.recipe.column.line')}
          </th>
          <th scope="col">{t('production.recipe.column.item')}</th>
          <th scope="col">{t('production.recipe.column.stage')}</th>
          {amountColumns.map((columnKey) => (
            <th key={columnKey} scope="col" className="lq-qty">
              {t(columnKey)}
            </th>
          ))}
        </>
      }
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
