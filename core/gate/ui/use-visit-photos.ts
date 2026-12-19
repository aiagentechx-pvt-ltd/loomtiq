import { useState } from 'react';
import type { VisitPhoto } from './visit-photos';

/**
 * The photos of the visit being typed: the stored ones, how many uploads are still running, and a
 * key that changes on `clear` so the photo control starts empty for the next vehicle.
 */
export function useVisitPhotos() {
  const [photos, setPhotos] = useState<readonly VisitPhoto[]>([]);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [controlKey, setControlKey] = useState(0);

  function clear() {
    setPhotos([]);
    setPendingUploads(0);
    setControlKey((current) => current + 1);
  }

  return { photos, setPhotos, pendingUploads, setPendingUploads, controlKey, clear };
}
