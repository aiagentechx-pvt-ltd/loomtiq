import type { ReactNode } from 'react';
import { Button } from '../components/controls';
import { InlineAlert } from '../components/feedback';
import type { MessageKey } from '../i18n/en';
import { formatFileSize } from './format-file-size';
import type { LocalPhotoRow } from './use-photo-capture';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export function PhotoCaptureStoredRow({
  name,
  previewUrl,
  sizeBytes,
  onRemove,
  removeLabel,
  translate,
}: {
  name: string;
  previewUrl?: string;
  sizeBytes: number;
  onRemove?: () => void;
  removeLabel: string;
  translate: Translate;
}) {
  return (
    <PhotoCaptureRowShell
      name={name}
      previewUrl={previewUrl}
      statusLine={formatFileSize(sizeBytes, translate)}
      onRemove={onRemove}
      removeLabel={removeLabel}
    />
  );
}

export function PhotoCaptureLocalRow({
  row,
  onRemove,
  onRetry,
  removeLabel,
  translate,
}: {
  row: LocalPhotoRow;
  onRemove?: () => void;
  onRetry?: () => void;
  removeLabel: string;
  translate: Translate;
}) {
  const statusLine =
    row.status === 'uploading'
      ? translate('photoCapture.uploading')
      : formatFileSize(row.file.size, translate);
  const retryAction = onRetry
    ? { label: translate('photoCapture.retry'), onClick: onRetry }
    : undefined;

  return (
    <>
      <PhotoCaptureRowShell
        name={row.file.name}
        previewUrl={row.previewUrl}
        statusLine={statusLine}
        onRemove={onRemove}
        removeLabel={removeLabel}
      />
      {row.status === 'failed' ? (
        <InlineAlert
          tone="error"
          title={translate('photoCapture.uploadFailed')}
          action={retryAction}
        />
      ) : null}
    </>
  );
}

function PhotoCaptureRowShell({
  name,
  previewUrl,
  statusLine,
  onRemove,
  removeLabel,
}: {
  name: string;
  previewUrl?: string;
  statusLine: ReactNode;
  onRemove?: () => void;
  removeLabel: string;
}) {
  return (
    <div className="lq-photo-capture-row-main">
      {previewUrl ? (
        <img className="lq-photo-capture-thumb" src={previewUrl} alt="" />
      ) : (
        <span className="lq-photo-capture-thumb lq-photo-capture-thumb-empty" aria-hidden />
      )}
      <span className="lq-photo-capture-copy">
        <span className="lq-photo-capture-name">{name}</span>
        <span className="lq-photo-capture-status">{statusLine}</span>
      </span>
      {onRemove ? (
        <Button size="small" onClick={onRemove} aria-label={`${removeLabel} ${name}`}>
          {removeLabel}
        </Button>
      ) : null}
    </div>
  );
}
