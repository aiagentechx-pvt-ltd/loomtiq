import type { DispatchSheet } from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** What the guard counts on the truck: one row per dispatch line, with the unit it sits in. */
export function GatePassItems({ lines }: { lines: DispatchSheet['lines'] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('shipping.sheet.pass.items')}>
      <thead>
        <tr>
          <th scope="col">{t('shipping.sheet.pass.column.line')}</th>
          <th scope="col">{t('shipping.sheet.column.item')}</th>
          <th scope="col">{t('shipping.sheet.pass.column.lot')}</th>
          <th scope="col">{t('shipping.sheet.pass.column.unit')}</th>
          <th scope="col" className="lq-qty">
            {t('shipping.sheet.column.quantity')}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.lineNumber}>
            <td>{line.lineNumber}</td>
            <td>
              {line.item.code} {line.item.name}
              {line.variant === null ? null : ` ${line.variant.label}`}
            </td>
            <td>{textOrDash(line.lotCode)}</td>
            <td>{line.namedUnit?.code ?? t('shipping.sheet.loose')}</td>
            <td className="lq-qty">{quantityText(line.quantity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
