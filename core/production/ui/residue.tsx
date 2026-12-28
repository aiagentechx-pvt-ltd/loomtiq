import type { ProductionOrder } from '@loomtiq/contracts';
import { InlineAlert, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** What rounding left over. When it fits no line nothing is scaled, and the order cannot be released. */
export function Residue({ order: { residue, lines } }: { order: ProductionOrder }) {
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
