import type { MessageKey } from '../i18n/en';
import { PhotoCaptureLocalRow, PhotoCaptureStoredRow } from './photo-capture-row';
import type { LocalPhotoRow } from './use-photo-capture';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export function PhotoCaptureList<T>({
  value,
  storedPreviewUrls,
  localRows,
  storedMeta,
  disabled,
  removeLabel,
  translate,
  onRemoveStored,
  onRemoveLocal,
  onRetry,
}: {
  value: readonly T[];
  storedPreviewUrls: readonly (string | undefined)[];
  localRows: readonly LocalPhotoRow[];
  storedMeta: (item: T) => { name: string; sizeBytes: number };
  disabled?: boolean;
  removeLabel: string;
  translate: Translate;
  onRemoveStored: (index: number) => void;
  onRemoveLocal: (rowId: string) => void;
  onRetry: (row: LocalPhotoRow) => void;
}) {
  if (value.length === 0 && localRows.length === 0) {
    return null;
  }

  return (
    <ul className="lq-photo-capture-list" role="list">
      {value.map((item, index) => {
        const meta = storedMeta(item);
        return (
          <li key={`stored-${index}`} className="lq-photo-capture-row">
            <PhotoCaptureStoredRow
              name={meta.name}
              previewUrl={storedPreviewUrls[index]}
              sizeBytes={meta.sizeBytes}
              onRemove={disabled ? undefined : () => onRemoveStored(index)}
              removeLabel={removeLabel}
              translate={translate}
            />
          </li>
        );
      })}
      {localRows.map((row) => (
        <li key={row.id} className="lq-photo-capture-row">
          <PhotoCaptureLocalRow
            row={row}
            onRemove={disabled ? undefined : () => onRemoveLocal(row.id)}
            onRetry={disabled ? undefined : () => onRetry(row)}
            removeLabel={removeLabel}
            translate={translate}
          />
        </li>
      ))}
    </ul>
  );
}
