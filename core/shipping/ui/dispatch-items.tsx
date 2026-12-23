import type { DispatchSheet } from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { sumQuantities } from './use-create-dispatch';

type SheetLine = DispatchSheet['lines'][number];

interface ItemGroup {
  key: string;
  name: string;
  lines: SheetLine[];
}

/** The lines of one item and variant together, in the order first met. */
function groupByItem(lines: readonly SheetLine[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();
  for (const line of lines) {
    const { item, variant } = line;
    const key = `${item.id}/${variant?.id ?? ''}`;
    const name = `${item.code} ${item.name}${variant === null ? '' : ` ${variant.label}`}`;
    const group = groups.get(key) ?? { key, name, lines: [] };
    group.lines.push(line);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** How many units the clerk named for these lines; null when all of it is loose stock. */
function namedUnitCount(lines: readonly SheetLine[]): string | null {
  const codes = new Set(lines.flatMap((line) => line.namedUnit?.code ?? []));
  return codes.size === 0 ? null : String(codes.size);
}

function quantityWords(lines: readonly SheetLine[]): string {
  return sumQuantities(lines.map((line) => line.quantity))
    .map(quantityText)
    .join(', ');
}

/** What a dispatch carries, one row per item and variant: how many named units, and how much. */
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
        {groupByItem(lines).map((group) => (
          <tr key={group.key}>
            <td>{group.name}</td>
            <td className="lq-qty">{textOrDash(namedUnitCount(group.lines))}</td>
            <td className="lq-qty">{quantityWords(group.lines)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
