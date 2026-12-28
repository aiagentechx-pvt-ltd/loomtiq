import { useId, useRef, type ChangeEvent } from 'react';
import { Button } from '../components/controls';
import { useMessages } from '../provider/use-ui';
import { PhotoCaptureList } from './photo-capture-list';
import type { UploadFileResult } from './upload-file';
import { useUnstoredReport, type UnstoredPhotos } from './use-unstored-report';
import { usePhotoCapture } from './use-photo-capture';

export interface PhotoCaptureProps<T> {
  value: readonly T[];
  onChange: (next: readonly T[]) => void;
  minCount: number;
  maxCount: number;
  upload: (file: File) => Promise<UploadFileResult>;
  toStored: (body: unknown, file: File) => T;
  storedMeta: (item: T) => { name: string; sizeBytes: number };
  disabled?: boolean;
  /** Told once at the start and when the number of picked photos that are not stored changes, so a form can wait for them. */
  onUnstoredChange?: (unstored: UnstoredPhotos) => void;
}

/**
 * Pick or capture images, upload each through the caller's port, and hold stored references until
 * the screen saves. Rows show a preview, the uploading word or a stored size, remove, and retry on
 * failure. Retry is omitted while the control is disabled.
 */
export function PhotoCapture<T>(props: PhotoCaptureProps<T>) {
  const { value, minCount, maxCount, storedMeta, disabled } = props;
  const translate = useMessages();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const capture = usePhotoCapture(props);
  useUnstoredReport(capture.localRows, props.onUnstoredChange);

  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (list) {
      capture.addFiles([...list]);
    }
    event.target.value = '';
  };

  const addLabelKey = capture.totalCount === 0 ? 'photoCapture.takePhoto' : 'photoCapture.addPhoto';

  return (
    <div className="lq-photo-capture">
      <p className="lq-photo-capture-count">
        {translate('photoCapture.countOf', { current: capture.totalCount, max: maxCount })}
      </p>
      {minCount > 0 ? (
        <p className="lq-photo-capture-min">
          {translate('photoCapture.minRequired', { min: minCount })}
        </p>
      ) : null}
      <input
        id={inputId}
        ref={inputRef}
        className="lq-sr-only"
        // The visible button is the control people and assistive technology use; this input
        // only opens the camera or file picker for it and cannot be focused.
        aria-hidden="true"
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        disabled={!capture.canAdd}
        tabIndex={-1}
        onChange={onInputChange}
      />
      <Button disabled={!capture.canAdd} onClick={() => inputRef.current?.click()}>
        {translate(addLabelKey)}
      </Button>
      <PhotoCaptureList
        value={value}
        storedPreviewUrls={capture.storedPreviewUrls}
        localRows={capture.localRows}
        storedMeta={storedMeta}
        disabled={disabled}
        removeLabel={translate('photoCapture.remove')}
        translate={translate}
        onRemoveStored={capture.removeStored}
        onRemoveLocal={capture.removeLocalRow}
        onRetry={(row) => void capture.runUpload(row.id, row.file, row.previewUrl)}
      />
    </div>
  );
}
