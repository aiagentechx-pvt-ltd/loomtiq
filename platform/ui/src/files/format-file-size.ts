import type { MessageKey } from '../i18n/en';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/** Human-readable size for attachment rows; values are decimal strings in the catalogue. */
export function formatFileSize(bytes: number, translate: Translate): string {
  if (bytes < 1024) {
    return translate('photoCapture.fileSize.bytes', { value: bytes });
  }
  if (bytes < 1024 * 1024) {
    return translate('photoCapture.fileSize.kilobytes', { value: (bytes / 1024).toFixed(1) });
  }
  return translate('photoCapture.fileSize.megabytes', {
    value: (bytes / (1024 * 1024)).toFixed(1),
  });
}
