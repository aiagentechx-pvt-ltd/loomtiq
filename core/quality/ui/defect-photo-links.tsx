import type { CSSProperties } from 'react';
import { capturePaths, type InspectionUnitView } from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';

const listStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  margin: 0,
  padding: 0,
  listStyle: 'none',
};

type DefectLine = Pick<InspectionUnitView['defects'][number], 'lineId' | 'photoFileIds'>;

/** The address of one photo of a recorded defect; the server checks who may see it. */
function defectPhotoHref(unitId: string, lineId: string, fileId: string): string {
  return capturePaths.defectPhoto
    .replace('{inspectionUnitId}', encodeURIComponent(unitId))
    .replace('{lineId}', encodeURIComponent(lineId))
    .replace('{fileId}', encodeURIComponent(fileId));
}

export interface DefectPhotoLinksProps {
  inspectionUnitId: string;
  line: DefectLine;
  /** Names the defect in each link's label, so the links of two rows differ. */
  defectLabel: string;
}

/** The saved photos of a defect, each opening in a tab of its own. Nothing for a defect with none. */
export function DefectPhotoLinks({ inspectionUnitId, line, defectLabel }: DefectPhotoLinksProps) {
  const t = useMessages();
  if (line.photoFileIds.length === 0) return null;
  return (
    <ul style={listStyle}>
      {line.photoFileIds.map((fileId, index) => (
        <li key={fileId}>
          <a
            className="lq-code-link"
            href={defectPhotoHref(inspectionUnitId, line.lineId, fileId)}
            target="_blank"
            rel="noreferrer"
            aria-label={t('quality.defect.photos.open', { number: index + 1, defect: defectLabel })}
          >
            {t('quality.defect.photos.number', { number: index + 1 })}
          </a>
        </li>
      ))}
    </ul>
  );
}
