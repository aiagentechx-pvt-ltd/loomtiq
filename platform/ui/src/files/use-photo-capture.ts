import { useCallback } from 'react';
import type { UploadFileResult } from './upload-file';
import { useLocalPhotoRows } from './use-local-photo-rows';
import { useStoredPhotoPreviews } from './use-stored-photo-previews';

type LocalStatus = 'uploading' | 'failed';

export interface LocalPhotoRow {
  id: string;
  file: File;
  previewUrl: string;
  status: LocalStatus;
}

export function usePhotoCapture<T>(options: {
  value: readonly T[];
  onChange: (next: readonly T[]) => void;
  maxCount: number;
  disabled?: boolean;
  upload: (file: File) => Promise<UploadFileResult>;
  toStored: (body: unknown, file: File) => T;
}) {
  const { value, onChange, maxCount, disabled, upload, toStored } = options;
  const previews = useStoredPhotoPreviews();

  const rows = useLocalPhotoRows({
    value,
    onChange,
    maxCount,
    upload,
    toStored,
    rememberPreview: previews.rememberPreview,
    revokePreview: previews.revokePreview,
  });

  const totalCount = value.length + rows.localRows.length;
  const canAdd = !disabled && totalCount < maxCount;

  const addFiles = useCallback(
    (files: readonly File[]) => {
      if (!canAdd) {
        return;
      }
      rows.addFiles(files);
    },
    [canAdd, rows],
  );

  const removeStored = useCallback(
    (index: number) => {
      previews.forgetPreviewAt(index);
      onChange(value.filter((_, position) => position !== index));
    },
    [onChange, previews, value],
  );

  return {
    totalCount,
    canAdd,
    localRows: rows.localRows,
    storedPreviewUrls: previews.storedPreviewUrls,
    addFiles,
    runUpload: rows.runUpload,
    removeLocalRow: rows.removeLocalRow,
    removeStored,
  };
}
