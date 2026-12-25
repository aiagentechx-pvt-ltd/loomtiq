import type { InspectionUnitView, WorklistRow } from '@loomtiq/contracts';
import { quantityText, SectionCard, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

type RequestLot = NonNullable<WorklistRow['lots']>[number];

const columns: readonly { word: MessageKey; isNumeric: boolean }[] = [
  { word: 'quality.disposition.lots.column.lot', isNumeric: false },
  { word: 'quality.disposition.lots.column.quantity', isNumeric: true },
  { word: 'quality.disposition.lots.column.inspected', isNumeric: false },
  { word: 'quality.disposition.lots.column.units', isNumeric: false },
];

/** An inspection names each of its units by the unit's code. */
function finishedCount({ handlingUnitCodes }: RequestLot, units: readonly InspectionUnitView[]) {
  return units.filter((unit) => unit.state === 'finished' && handlingUnitCodes.includes(unit.label))
    .length;
}

export interface RequestLotsCardProps {
  lots: readonly RequestLot[];
  /** The units of the request's inspection: empty before it starts, null when they are not known. */
  units: readonly InspectionUnitView[] | null;
}

/**
 * The lots one decision covers, each with its units and how many of them are inspected. The result is
 * for the whole request, so only this card shows that a lot has no inspected unit.
 */
export function RequestLotsCard({ lots, units }: RequestLotsCardProps) {
  const t = useMessages();
  const title = t('quality.disposition.lots.title');
  return (
    <SectionCard title={title}>
      <table className="lq-plan-table" aria-label={title}>
        <thead>
          <tr>
            {columns.map(({ word, isNumeric }) => (
              <th key={word} scope="col" className={isNumeric ? 'lq-qty' : undefined}>
                {t(word)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lots.map((lot) => (
            <tr key={lot.code}>
              <td>
                <strong>{lot.code}</strong>
              </td>
              <td className="lq-qty">{quantityText(lot.quantity)}</td>
              <td>
                {textOrDash(
                  units &&
                    t('quality.disposition.lots.inspected', {
                      finished: finishedCount(lot, units),
                      total: lot.handlingUnitCodes.length,
                    }),
                )}
              </td>
              <td>{lot.handlingUnitCodes.join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lq-field-hint">{t('quality.disposition.lots.oneDecision')}</p>
    </SectionCard>
  );
}
