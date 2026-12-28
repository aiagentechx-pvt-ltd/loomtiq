import { useEffect, useRef } from 'react';
import type { LocalPhotoRow } from './use-photo-capture';

/** Picked photos that are not stored: those on their way, and those that wait for Retry or Remove. */
export interface UnstoredPhotos {
  uploading: number;
  failed: number;
}

/** Reports the two counts when one of them changes, whatever function the caller passes on a render. */
export function useUnstoredReport(
  rows: readonly LocalPhotoRow[],
  onChange: ((unstored: UnstoredPhotos) => void) | undefined,
) {
  const report = useRef(onChange);
  report.current = onChange;
  const failed = rows.filter((row) => row.status === 'failed').length;
  const uploading = rows.length - failed;
  useEffect(() => {
    report.current?.({ uploading, failed });
  }, [uploading, failed]);
}
