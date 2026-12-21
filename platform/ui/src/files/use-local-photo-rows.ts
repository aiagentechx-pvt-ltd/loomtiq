import { useCallback, useEffect, useRef, useState } from 'react';
import { queuePhotoFiles, runPhotoUpload } from './photo-capture-upload';
import type { UploadFileResult } from './upload-file';
import type { LocalPhotoRow } from './use-photo-capture';

type LocalPhotoRowsOptions<T> = {
  value: readonly T[];
  onChange: (next: readonly T[]) => void;
  maxCount: number;
  upload: (file: File) => Promise<UploadFileResult>;
  toStored: (body: unknown, file: File) => T;
  rememberPreview: (previewUrl: string, index: number) => void;
  revokePreview: (url: string) => void;
};

function usePhotoRowList(revokePreview: (url: string) => void) {
  const [localRows, setLocalRows] = useState<readonly LocalPhotoRow[]>([]);
  const localRowsRef = useRef(localRows);
  localRowsRef.current = localRows;

  useEffect(() => {
    return () => {
      for (const row of localRowsRef.current) {
        revokePreview(row.previewUrl);
      }
    };
  }, [revokePreview]);

  const commitLocalRows = useCallback((next: readonly LocalPhotoRow[]) => {
    localRowsRef.current = next;
    setLocalRows(next);
  }, []);

  const detachLocalRow = useCallback(
    (rowId: string) => {
      commitLocalRows(localRowsRef.current.filter((entry) => entry.id !== rowId));
    },
    [commitLocalRows],
  );

  const removeLocalRow = useCallback(
    (rowId: string) => {
      const row = localRowsRef.current.find((entry) => entry.id === rowId);
      if (row) {
        revokePreview(row.previewUrl);
      }
      detachLocalRow(rowId);
    },
    [detachLocalRow, revokePreview],
  );

  return { localRows, localRowsRef, commitLocalRows, detachLocalRow, removeLocalRow };
}

export function useLocalPhotoRows<T>(options: LocalPhotoRowsOptions<T>) {
  const { value, onChange, maxCount, upload, toStored, rememberPreview, revokePreview } = options;
  const valueRef = useRef(value);
  valueRef.current = value;
  const { localRows, localRowsRef, commitLocalRows, detachLocalRow, removeLocalRow } =
    usePhotoRowList(revokePreview);
  const totalCount = value.length + localRows.length;

  const runUpload = useCallback(
    (rowId: string, file: File, previewUrl: string) => {
      void runPhotoUpload({
        rowId,
        file,
        previewUrl,
        upload,
        toStored,
        valueRef,
        onChange,
        rememberPreview,
        localRowsRef,
        commitLocalRows,
        detachLocalRow,
      });
    },
    [commitLocalRows, detachLocalRow, localRowsRef, onChange, rememberPreview, toStored, upload],
  );

  const addFiles = useCallback(
    (files: readonly File[]) => {
      queuePhotoFiles({
        files,
        maxCount,
        totalCount,
        localRowsRef,
        commitLocalRows,
        runUpload,
      });
    },
    [commitLocalRows, localRowsRef, maxCount, runUpload, totalCount],
  );

  return { localRows, totalCount, addFiles, runUpload, removeLocalRow };
}
