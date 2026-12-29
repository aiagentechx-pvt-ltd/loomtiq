import type { InspectionUnitView } from '@loomtiq/contracts';
import { DefectPhotoLinks } from '@loomtiq/quality/ui';
import { Button, quantityText, SectionCard, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DefectCatalogue } from './use-inspection-run';
import { useZoneInitials } from './zone-initials';

type DefectLine = InspectionUnitView['defects'][number];

export interface DefectsTableProps {
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
  canVoid: boolean;
  onVoid: (lineId: string) => void;
}

export function labelOf(
  entries: readonly { code: string; label: string }[],
  code: string | null,
): string {
  if (code === null) return textOrDash(null);
  return entries.find((entry) => entry.code === code)?.label ?? code;
}

interface DefectRowProps {
  inspectionUnitId: string;
  line: DefectLine;
  catalogue: DefectCatalogue;
  canVoid: boolean;
  onVoid: (lineId: string) => void;
}

function DefectRow({ inspectionUnitId, line, catalogue, canVoid, onVoid }: DefectRowProps) {
  const t = useMessages();
  const zoneInitials = useZoneInitials();
  const defect = labelOf(catalogue.defects, line.defectCode);
  const zone = catalogue.zones.find((entry) => entry.code === line.zone);
  return (
    <tr>
      <td>{quantityText(line.along)}</td>
      <td>{zone === undefined ? labelOf(catalogue.zones, line.zone) : zoneInitials(zone)}</td>
      <td>{defect}</td>
      <td>{labelOf(catalogue.severityClasses, line.severityClass)}</td>
      <td>
        {textOrDash(line.photoFileIds.length === 0 ? null : String(line.photoFileIds.length))}
        <DefectPhotoLinks
          inspectionUnitId={inspectionUnitId}
          line={line}
          defectLabel={t('inspection.capture.defect.photosOf', {
            defect,
            along: quantityText(line.along),
          })}
        />
      </td>
      <td>
        <Button
          size="small"
          disabled={!canVoid}
          aria-label={t('inspection.capture.defect.voidRow', {
            defect,
            along: quantityText(line.along),
          })}
          onClick={() => onVoid(line.lineId)}
        >
          {t('inspection.capture.defect.void')}
        </Button>
      </td>
    </tr>
  );
}

/** The unit's defects as the server holds them, each with Void, and Undo last for the newest. */
export function DefectsTable({ unit, catalogue, canVoid, onVoid }: DefectsTableProps) {
  const t = useMessages();
  const lastLine = unit.defects.at(-1);
  return (
    <SectionCard
      title={t('inspection.capture.defect.tableTitle')}
      headerEnd={
        <Button
          disabled={!canVoid || lastLine === undefined}
          onClick={() => lastLine !== undefined && onVoid(lastLine.lineId)}
        >
          {t('inspection.capture.defect.undoLast')}
        </Button>
      }
    >
      {lastLine === undefined ? (
        <p role="status">{t('inspection.capture.defect.empty')}</p>
      ) : (
        <table className="lq-plan-table" aria-label={t('inspection.capture.defect.tableTitle')}>
          <thead>
            <tr>
              <th scope="col">{t('inspection.capture.defect.column.along')}</th>
              <th scope="col">{t('inspection.capture.defect.column.zone')}</th>
              <th scope="col">{t('inspection.capture.defect.column.defect')}</th>
              <th scope="col">{t('inspection.capture.defect.column.severity')}</th>
              <th scope="col">{t('inspection.capture.defect.column.photo')}</th>
              <th scope="col">{t('inspection.capture.defect.column.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {unit.defects.map((line) => (
              <DefectRow
                key={line.lineId}
                inspectionUnitId={unit.inspectionUnitId}
                line={line}
                catalogue={catalogue}
                canVoid={canVoid}
                onVoid={onVoid}
              />
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}
