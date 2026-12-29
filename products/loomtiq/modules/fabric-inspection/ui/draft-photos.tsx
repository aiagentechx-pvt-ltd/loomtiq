import type { InspectionUnitView } from '@loomtiq/contracts';
import { DefectPhotos, type PendingPhoto, type QualityInspectionApi } from '@loomtiq/quality/ui';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { DefectDraft } from './defect-draft';

const pendingWords = {
  uploading: 'inspection.capture.defect.photoUploading',
  failed: 'inspection.capture.defect.photoFailed',
} as const satisfies Record<PendingPhoto, MessageKey>;

interface DraftPhotosProps {
  api: Pick<QualityInspectionApi, 'uploadPhoto'>;
  unit: InspectionUnitView;
  draft: DefectDraft;
  canAdd: boolean;
}

/** The photos of the defect being entered, and why the defect waits for them. Nothing for a finished unit. */
export function DraftPhotos({ api, unit, draft, canAdd }: DraftPhotosProps) {
  const t = useMessages();
  if (unit.state === 'finished') return null;
  return (
    <>
      <DefectPhotos
        key={draft.addedCount}
        photos={draft.photos}
        onChange={draft.setPhotos}
        uploadPhoto={api.uploadPhoto?.bind(api)}
        disabled={!canAdd}
        onPendingChange={draft.setPendingPhoto}
      />
      {draft.pendingPhoto === null ? null : <p>{t(pendingWords[draft.pendingPhoto])}</p>}
    </>
  );
}
