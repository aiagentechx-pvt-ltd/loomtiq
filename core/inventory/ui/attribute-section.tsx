import type { StockAttribute } from '@loomtiq/contracts';
import { textOrDash, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface AttributeSectionProps {
  heading: string;
  attributes: readonly StockAttribute[];
}

/** A lot's or handling unit's attributes, each with where its value came from. */
export function AttributeSection({ heading, attributes }: AttributeSectionProps) {
  const t = useMessages();
  return (
    <section className="lq-detail-section">
      <h3>{heading}</h3>
      <table className="lq-plan-table" aria-label={heading}>
        <thead>
          <tr>
            <th scope="col">{t('inventory.attribute.code')}</th>
            <th scope="col">{t('inventory.attribute.value')}</th>
            <th scope="col">{t('inventory.attribute.unit')}</th>
            <th scope="col">{t('inventory.attribute.source')}</th>
          </tr>
        </thead>
        <tbody>
          {attributes.map((attribute) => (
            <tr key={`${attribute.code}-${attribute.source}`}>
              <td>{attribute.code}</td>
              <td>{attribute.value}</td>
              <td>
                {textOrDash(attribute.unit === undefined ? undefined : unitSymbol(attribute.unit))}
              </td>
              <td>{t(`inventory.source.${attribute.source}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
