import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

/** The headings of a table of order lines: line, item and stage, then its quantities. */
export function LineHeadings({ quantityKeys }: { quantityKeys: readonly MessageKey[] }) {
  const t = useMessages();
  return (
    <>
      <th scope="col" className="lq-qty">
        {t('production.recipe.column.line')}
      </th>
      <th scope="col">{t('production.recipe.column.item')}</th>
      <th scope="col">{t('production.recipe.column.stage')}</th>
      {quantityKeys.map((quantityKey) => (
        <th key={quantityKey} scope="col" className="lq-qty">
          {t(quantityKey)}
        </th>
      ))}
    </>
  );
}
