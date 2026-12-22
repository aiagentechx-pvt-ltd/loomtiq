import type { InspectionUnitView } from '@loomtiq/contracts';
import { quantityText, SectionCard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { labelOf } from './defects-table';
import type { DefectCatalogue } from './use-inspection-run';

export interface DefectsSoFarCardProps {
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
}

/** The unit's defects as short rows, a panel inside the unit's result card: where, which defect, and the points it takes. */
export function DefectsSoFarCard({ unit, catalogue }: DefectsSoFarCardProps) {
  const t = useMessages();
  return (
    <SectionCard variant="inset" title={t('inspection.capture.tablet.defectsSoFar')}>
      {unit.defects.length === 0 ? (
        <p role="status">{t('inspection.capture.defect.empty')}</p>
      ) : (
        unit.defects.map((line) => (
          <div key={line.lineId} className="lq-page-actions">
            <span>
              {quantityText(line.along)} · {labelOf(catalogue.defects, line.defectCode)}
            </span>
            <b>{labelOf(catalogue.severityClasses, line.severityClass)}</b>
          </div>
        ))
      )}
    </SectionCard>
  );
}
