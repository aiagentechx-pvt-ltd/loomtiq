const REVOKE_AFTER_MS = 40_000;

type DownloadFileArgs =
  { fileName: string; text: string; contentType: string } | { fileName: string; blob: Blob };

/**
 * Saves text or a blob the browser already has as a local file.
 * Not for server files: those stay `<a href download>` so the session cookie goes with them.
 */
export function downloadFile(file: DownloadFileArgs): void {
  const blob = 'blob' in file ? file.blob : new Blob([file.text], { type: file.contentType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = file.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Browsers fire no event when a download starts, and they read the URL after click() returns.
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, REVOKE_AFTER_MS);
}

export type DownloadFile = typeof downloadFile;
