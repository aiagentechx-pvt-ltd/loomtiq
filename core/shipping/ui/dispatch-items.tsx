import type { DispatchSheet, Quantity } from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { sumQuantities } from './use-create-dispatch';

type SheetLine = DispatchSheet['lines'][number];

interface ItemTotal {
  key: string;
  name: string;
  /** Null when all of the item is loose stock. */
  unitCount: string | null;
  quantities: Quantity[];
}

function totalOf(key: string, lines: readonly [SheetLine, ...SheetLine[]]): ItemTotal {
  const [{ item, variant }] = lines;
  const unitIds = new Set(lines.flatMap((line) => (line.namedUnit ? [line.namedUnit.id] : [])));
  return {
    key,
    name: [item.code, item.name, variant?.label].filter(Boolean).join(' '),
    unitCount: unitIds.size === 0 ? null : String(unitIds.size),
    quantities: sumQuantities(lines.map((line) => line.quantity)),
  };
}

/** One total per item and variant, in the order first met. */
function totalsByItem(lines: readonly SheetLine[]): ItemTotal[] {
  const linesByItem = new Map<string, [SheetLine, ...SheetLine[]]>();
  for (const line of lines) {
    const key = `${line.item.id}/${line.variant?.id ?? ''}`;
    const sameItem = linesByItem.get(key);
    if (sameItem === undefined) {
      linesByItem.set(key, [line]);
    } else {
      sameItem.push(line);
    }
  }
  return [...linesByItem].map(([key, itemLines]) => totalOf(key, itemLines));
}

/** What a dispatch carries, one row per item: the units that hold it and how much there is. */
export function DispatchItems({ lines }: { lines: readonly SheetLine[] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('shipping.detail.items')}>
      <thead>
        <tr>
          <th scope="col">{t('shipping.sheet.column.item')}</th>
          <th scope="col" className="lq-qty">
            {t('shipping.column.units')}
          </th>
          <th scope="col" className="lq-qty">
            {t('shipping.sheet.column.quantity')}
          </th>
        </tr>
      </thead>
      <tbody>
        {totalsByItem(lines).map((total) => (
          <tr key={total.key}>
            <td>{total.name}</td>
            <td className="lq-qty">{textOrDash(total.unitCount)}</td>
            <td className="lq-qty">{total.quantities.map(quantityText).join(', ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
