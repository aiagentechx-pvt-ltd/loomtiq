import { useState } from 'react';
import { z } from 'zod';
import { qualityLimits } from '@loomtiq/contracts';
import { DisabledReason, PhotoCapture, type UnstoredPhotos } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence } from '@loomtiq/write/envelope';
import type { QualityInspectionApi, StoredPhoto } from './quality-inspection-api';

/** A stored photo of a defect that is not recorded yet, with what the list shows. */
export interface DefectPhoto extends StoredPhoto {
  sizeBytes: number;
}

/** The last photo that was refused, and why in the server's words. */
interface PhotoRefusal {
  file: File;
  words: string;
}

/** A picked photo that is not stored: on its way, or failed and waiting for Retry or Remove. */
export type PendingPhoto = 'uploading' | 'failed';

export interface DefectPhotosProps {
  photos: readonly DefectPhoto[];
  onChange: (photos: readonly DefectPhoto[]) => void;
  /** Without it the control is off and says why. */
  uploadPhoto?: QualityInspectionApi['uploadPhoto'];
  disabled?: boolean;
  /** Told why the form has to wait for a picked photo that is not stored, or null when it need not. */
  onPendingChange?: (pending: PendingPhoto | null) => void;
}

const storedPhotoSchema = z.object({ id: z.uuid(), name: z.string() });
const nothingUnstored: UnstoredPhotos = { uploading: 0, failed: 0 };

function pendingPhoto({ uploading, failed }: UnstoredPhotos): PendingPhoto | null {
  if (uploading > 0) return 'uploading';
  return failed > 0 ? 'failed' : null;
}

interface PhotoStatusProps {
  storedCount: number;
  unstored: UnstoredPhotos;
  refusal: PhotoRefusal | null;
}

/**
 * Announces what the uploads do; the rows above already show that. The reason of a refusal and the
 * limit are shown too, because no row says them.
 */
function PhotoStatus({ storedCount, unstored, refusal }: PhotoStatusProps) {
  const t = useMessages();
  const { uploading, failed } = unstored;
  const max = qualityLimits.defectPhotosMax;
  return (
    <div role="status">
      {uploading > 0 ? (
        <p className="lq-sr-only">{t('quality.defect.photos.uploading', { count: uploading })}</p>
      ) : null}
      {failed > 0 ? (
        <p className="lq-sr-only">{t('quality.defect.photos.failed', { count: failed })}</p>
      ) : null}
      {failed > 0 && refusal !== null ? <p>{refusal.words}</p> : null}
      {storedCount > 0 ? (
        <p className="lq-sr-only">{t('quality.defect.photos.stored', { count: storedCount })}</p>
      ) : null}
      {storedCount + uploading + failed >= max ? (
        <p>{t('quality.defect.photos.limit', { max })}</p>
      ) : null}
    </div>
  );
}

/** The photos of one defect as it is recorded: pick or take them, see each upload, retry or remove. */
export function DefectPhotos({
  photos,
  onChange,
  uploadPhoto,
  disabled = false,
  onPendingChange,
}: DefectPhotosProps) {
  const t = useMessages();
  const [unstored, setUnstored] = useState(nothingUnstored);
  const [refusal, setRefusal] = useState<PhotoRefusal | null>(null);
  if (!uploadPhoto) {
    return (
      <DisabledReason reason={t('quality.defect.photos.noUpload')}>
        {t('photoCapture.takePhoto')}
      </DisabledReason>
    );
  }
  return (
    <fieldset className="lq-form-section">
      <legend>{t('quality.defect.photos.title')}</legend>
      <PhotoCapture<DefectPhoto>
        value={photos}
        onChange={onChange}
        minCount={0}
        maxCount={qualityLimits.defectPhotosMax}
        disabled={disabled}
        upload={async (file) => {
          // A new try of the refused photo; another photo leaves its reason on screen.
          setRefusal((last) => (last?.file === file ? null : last));
          const outcome = await uploadPhoto(file);
          if (outcome.ok) return { ok: true, body: outcome.result };
          setRefusal({ file, words: refusalSentence(outcome.failure) });
          return { ok: false, step: 'complete', body: outcome.failure };
        }}
        toStored={(body, file) => ({ ...storedPhotoSchema.parse(body), sizeBytes: file.size })}
        storedMeta={({ name, sizeBytes }) => ({ name, sizeBytes })}
        onUnstoredChange={(next) => {
          setUnstored(next);
          onPendingChange?.(pendingPhoto(next));
        }}
      />
      <PhotoStatus storedCount={photos.length} unstored={unstored} refusal={refusal} />
    </fieldset>
  );
}
