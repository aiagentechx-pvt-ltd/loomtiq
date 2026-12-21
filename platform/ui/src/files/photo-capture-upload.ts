import type { UploadFileResult } from './upload-file';
import type { LocalPhotoRow } from './use-photo-capture';

function newRowId(): string {
  return crypto.randomUUID();
}

function rowIsListed(rows: readonly LocalPhotoRow[], rowId: string): boolean {
  return rows.some((entry) => entry.id === rowId);
}

function markRowFailed(
  localRowsRef: { current: readonly LocalPhotoRow[] },
  commitLocalRows: (next: readonly LocalPhotoRow[]) => void,
  rowId: string,
) {
  commitLocalRows(
    localRowsRef.current.map((entry) =>
      entry.id === rowId ? { ...entry, status: 'failed' as const } : entry,
    ),
  );
}

/**
 * A finished upload may change the stored list only while its local row is still there.
 * Removed rows are ignored, including when the upload later succeeds. The preview is stored
 * at the new value's index so a photo already in the list keeps its own slot.
 */
export async function runPhotoUpload<T>(options: {
  rowId: string;
  file: File;
  previewUrl: string;
  upload: (file: File) => Promise<UploadFileResult>;
  toStored: (body: unknown, file: File) => T;
  valueRef: { current: readonly T[] };
  onChange: (next: readonly T[]) => void;
  rememberPreview: (previewUrl: string, index: number) => void;
  localRowsRef: { current: readonly LocalPhotoRow[] };
  commitLocalRows: (next: readonly LocalPhotoRow[]) => void;
  detachLocalRow: (rowId: string) => void;
}) {
  const {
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
  } = options;

  commitLocalRows(
    localRowsRef.current.map((entry) =>
      entry.id === rowId ? { ...entry, status: 'uploading' as const } : entry,
    ),
  );

  try {
    const result = await upload(file);
    if (!rowIsListed(localRowsRef.current, rowId)) {
      return;
    }
    if (!result.ok) {
      markRowFailed(localRowsRef, commitLocalRows, rowId);
      return;
    }
    const stored = toStored(result.body, file);
    if (!rowIsListed(localRowsRef.current, rowId)) {
      return;
    }
    const nextValue = [...valueRef.current, stored];
    valueRef.current = nextValue;
    onChange(nextValue);
    rememberPreview(previewUrl, nextValue.length - 1);
    detachLocalRow(rowId);
  } catch {
    if (!rowIsListed(localRowsRef.current, rowId)) {
      return;
    }
    markRowFailed(localRowsRef, commitLocalRows, rowId);
  }
}

export function queuePhotoFiles(options: {
  files: readonly File[];
  maxCount: number;
  totalCount: number;
  localRowsRef: { current: readonly LocalPhotoRow[] };
  commitLocalRows: (next: readonly LocalPhotoRow[]) => void;
  runUpload: (rowId: string, file: File, previewUrl: string) => void;
}) {
  const { files, maxCount, totalCount, localRowsRef, commitLocalRows, runUpload } = options;
  if (files.length === 0 || totalCount >= maxCount) {
    return;
  }
  const room = maxCount - totalCount;
  const picked = files.slice(0, room);
  const created: LocalPhotoRow[] = picked.map((file) => ({
    id: newRowId(),
    file,
    previewUrl: URL.createObjectURL(file),
    status: 'uploading',
  }));
  commitLocalRows([...localRowsRef.current, ...created]);
  for (const row of created) {
    runUpload(row.id, row.file, row.previewUrl);
  }
}
