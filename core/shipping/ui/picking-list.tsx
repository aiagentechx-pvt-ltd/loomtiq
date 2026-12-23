import type { DispatchSheet } from '@loomtiq/contracts';
import { PrintDocument, quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CancelledBand, ShippedAt } from './dispatch-note';

const PICKED_BOX = '☐';

function unitCodeOf(line: DispatchSheet['lines'][number]): string {
  return line.namedUnit?.code ?? '';
}

/** In walking order: by place code, then unit code, then line number. */
function inPickingOrder(lines: DispatchSheet['lines']): DispatchSheet['lines'] {
  return [...lines].sort(
    (left, right) =>
      left.place.code.localeCompare(right.place.code) ||
      unitCodeOf(left).localeCompare(unitCodeOf(right)) ||
      left.lineNumber - right.lineNumber,
  );
}

/** What the picker walks with: one row per line, each with an empty box to tick. */
export function PickingList({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  const title = t('shipping.sheet.picking.titleWithNumber', { number: sheet.number });
  return (
    <PrintDocument ariaLabel={title}>
      <CancelledBand sheet={sheet} />
      <header>
        <h2>{title}</h2>
      </header>
      <table className="lq-plan-table" aria-label={t('shipping.sheet.picking.table')}>
        <thead>
          <tr>
            <th scope="col">{t('shipping.sheet.column.place')}</th>
            <th scope="col">{t('shipping.form.column.unit')}</th>
            <th scope="col">{t('shipping.sheet.column.item')}</th>
            <th scope="col">{t('shipping.sheet.column.variant')}</th>
            <th scope="col" className="lq-qty">
              {t('shipping.sheet.column.quantity')}
            </th>
            <th scope="col">{t('shipping.sheet.column.picked')}</th>
          </tr>
        </thead>
        <tbody>
          {inPickingOrder(sheet.lines).map((line) => (
            <tr key={line.lineNumber}>
              <td>{line.place.code}</td>
              <td>{textOrDash(line.namedUnit?.code)}</td>
              <td>
                {line.item.code} {line.item.name}
              </td>
              <td>{textOrDash(line.variant?.label)}</td>
              <td className="lq-qty">{quantityText(line.quantity)}</td>
              <td aria-label={t('shipping.sheet.picking.box', { item: line.item.code })}>
                {PICKED_BOX}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer>
        <ShippedAt sheet={sheet} />
      </footer>
    </PrintDocument>
  );
}
