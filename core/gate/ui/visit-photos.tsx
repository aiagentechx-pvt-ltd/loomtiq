import { useEffect, useRef } from 'react';
import { z } from 'zod';
import { gateLimits } from '@loomtiq/contracts';
import { DisabledReason, PhotoCapture } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** Stores one photo and names the file. The host wires it; `core/purchasing/ui/upload-photo.ts` has the same shape. */
export type GatePhotoUpload = (
  file: File,
) => Promise<
  { ok: true; photo: { id: string; name: string } } | { ok: false; failure: WriteFailureBody }
>;

/** A photo the guard attached: the stored file's id and what the list shows. */
export interface VisitPhoto {
  id: string;
  name: string;
  sizeBytes: number;
}

const storedPhotoSchema = z.object({ id: z.uuid(), name: z.string() });

export interface VisitPhotosProps {
  photos: readonly VisitPhoto[];
  /** Without it the control is off and says why. */
  uploadPhoto?: GatePhotoUpload;
  onChange: (photos: readonly VisitPhoto[]) => void;
  /** How many uploads are running now, so the form can wait for them. */
  onPendingChange?: (pending: number) => void;
}

/**
 * Counts the uploads in flight and ignores everything a removed control reports late, so a photo
 * that finishes after the form was cleared never reaches the next vehicle.
 */
function useLiveReports(
  photos: readonly VisitPhoto[],
  onChange: VisitPhotosProps['onChange'],
  onPendingChange: VisitPhotosProps['onPendingChange'],
) {
  const mounted = useRef(true);
  const pending = useRef(0);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function startUpload() {
    pending.current += 1;
    onPendingChange?.(pending.current);
  }
  function endUpload() {
    pending.current -= 1;
    if (mounted.current) onPendingChange?.(pending.current);
  }
  function change(next: readonly VisitPhoto[]) {
    if (mounted.current) onChange(next);
  }
  return { photosRef, startUpload, endUpload, change };
}

/** Up to the gate's photo limit of the seal and the vehicle, with the kit's own count. */
export function VisitPhotos({ photos, uploadPhoto, onChange, onPendingChange }: VisitPhotosProps) {
  const t = useMessages();
  const live = useLiveReports(photos, onChange, onPendingChange);
  return (
    <fieldset className="lq-form-section">
      <legend>{t('gate.photos.title')}</legend>
      {uploadPhoto ? (
        <PhotoCapture
          value={photos}
          onChange={live.change}
          minCount={0}
          maxCount={gateLimits.photosPerVisitMax}
          upload={async (file) => {
            live.startUpload();
            try {
              const result = await uploadPhoto(file);
              return result.ok
                ? { ok: true, body: result.photo }
                : { ok: false, step: 'complete', body: result.failure };
            } finally {
              live.endUpload();
            }
          }}
          toStored={(body, file) => {
            const stored = storedPhotoSchema.parse(body);
            if (live.photosRef.current.some((photo) => photo.id === stored.id)) {
              throw new Error(`Photo ${stored.id} is already attached to this visit`);
            }
            return { ...stored, sizeBytes: file.size };
          }}
          storedMeta={(photo) => ({ name: photo.name, sizeBytes: photo.sizeBytes })}
        />
      ) : (
        <DisabledReason reason={t('gate.photos.noUpload')}>{t('gate.photos.add')}</DisabledReason>
      )}
    </fieldset>
  );
}
