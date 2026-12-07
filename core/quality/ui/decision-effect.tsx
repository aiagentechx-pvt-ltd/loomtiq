import type { WorklistRow } from '@loomtiq/contracts';
import { FormSection, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** What release and reject each do to the lot's stock, shown before the inspector decides. */
export function DecisionEffect({ row }: { row: WorklistRow }) {
  const t = useMessages();
  const quantity = quantityText(row.lot.quantity);
  return (
    <FormSection titleKey="quality.effect.heading">
      <p className="lq-field-wide">{t('quality.effect.release', { quantity })}</p>
      <p className="lq-field-wide">{t('quality.effect.reject', { quantity })}</p>
      <p className="lq-field-wide">{t('quality.effect.stockNote')}</p>
    </FormSection>
  );
}
