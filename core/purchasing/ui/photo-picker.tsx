import { useCallback, useId, useState, type ChangeEvent } from 'react';
import { Button } from '@loomtiq/ui/form';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { PhotoUploadResult } from './purchasing-read-api';

const PHOTO_CONTENT_TYPES = ['image/png', 'image/jpeg'];

interface PhotoEntry {
  /** Our own key: two photos may share a name. */
  key: string;
  name: string;
  state: 'uploading' | 'done' | 'failed';
  fileId: string | null;
  /** The server holds the photo, so it has a path to open. */
  saved: boolean;
  /** Null for a photo the draft already held: it has no file here, so it never retries. */
  file: File | null;
}

export interface PhotoList {
  photos: PhotoEntry[];
  /** The ids of the photos that are stored, in the order they were added. */
  fileIds: string[];
  uploading: boolean;
  full: boolean;
  add: (files: File[]) => void;
  retry: (key: string) => void;
  remove: (key: string) => void;
  markSaved: (fileIds: readonly string[]) => void;
  /** Adds photos that are stored already, such as those of a removed discrepancy. */
  addStored: (fileIds: readonly string[]) => void;
  /** Replaces the list with the photos an open draft holds. */
  showSaved: (fileIds: readonly string[]) => void;
}

/** Entries for stored photos, numbered after the `shownCount` photos the list shows already. */
function savedEntries(fileIds: readonly string[], shownCount = 0): PhotoEntry[] {
  return fileIds.map((fileId, index) => ({
    key: fileId,
    name: translate('purchasing.receiving.photos.savedName', { number: shownCount + index + 1 }),
    state: 'done',
    fileId,
    saved: true,
    file: null,
  }));
}

/** Stored photos that open once the goods receipt is saved with them. */
function storedEntries(fileIds: readonly string[], shownCount: number): PhotoEntry[] {
  return savedEntries(fileIds, shownCount).map((entry) => ({ ...entry, saved: false }));
}

/** Uploads photos one by one; a failed one stays in the list with its file, so it can be retried. */
export function usePhotoList(
  upload: (file: File) => Promise<PhotoUploadResult>,
  limit: number,
): PhotoList {
  const [photos, setPhotos] = useState<PhotoEntry[]>([]);

  function change(key: string, update: Partial<PhotoEntry>) {
    setPhotos((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, ...update } : entry)),
    );
  }

  async function send(key: string, file: File) {
    change(key, { state: 'uploading' });
    const result = await upload(file).catch(() => null);
    change(key, result?.ok ? { state: 'done', fileId: result.photo.id } : { state: 'failed' });
  }

  function add(files: File[]) {
    const room = Math.max(limit - photos.length, 0);
    const chosen = files.slice(0, room).map((file) => ({ key: crypto.randomUUID(), file }));
    const added = chosen.map(({ key, file }) => ({
      key,
      name: file.name,
      state: 'uploading' as const,
      fileId: null,
      saved: false,
      file,
    }));
    setPhotos((current) => [...current, ...added]);
    chosen.forEach(({ key, file }) => void send(key, file));
  }

  const showSaved = useCallback(
    (fileIds: readonly string[]) => setPhotos(savedEntries(fileIds)),
    [],
  );

  return {
    photos,
    fileIds: photos.flatMap((entry) =>
      entry.state === 'done' && entry.fileId ? [entry.fileId] : [],
    ),
    uploading: photos.some((entry) => entry.state === 'uploading'),
    full: photos.length >= limit,
    add,
    retry: (key) => {
      const entry = photos.find((candidate) => candidate.key === key);
      if (entry?.file) void send(entry.key, entry.file);
    },
    remove: (key) => setPhotos((current) => current.filter((entry) => entry.key !== key)),
    showSaved,
    addStored: (fileIds) =>
      setPhotos((current) => [...current, ...storedEntries(fileIds, current.length)]),
    markSaved: (fileIds) =>
      setPhotos((current) =>
        current.map((entry) =>
          entry.fileId !== null && fileIds.includes(entry.fileId)
            ? { ...entry, saved: true }
            : entry,
        ),
      ),
  };
}

export interface PhotoPickerProps {
  label: string;
  list: PhotoList;
  /** Shown when no more photos fit. */
  limitMessage: string;
  disabled?: boolean;
  /** Where a saved photo opens, or null when there is none yet. */
  pathFor?: (fileId: string) => string | null;
}

function PhotoRow(props: { entry: PhotoEntry; list: PhotoList; href: string | null }) {
  const t = useMessages();
  const { entry, list, href } = props;
  if (entry.state === 'uploading') {
    return <li>{t('purchasing.receiving.photos.uploading', { name: entry.name })}</li>;
  }
  if (entry.state === 'failed') {
    return (
      <li>
        <span role="alert">{t('purchasing.receiving.photos.failed', { name: entry.name })}</span>{' '}
        <Button onClick={() => list.retry(entry.key)}>
          {t('purchasing.receiving.photos.retry', { name: entry.name })}
        </Button>{' '}
        <Button onClick={() => list.remove(entry.key)}>
          {t('purchasing.receiving.photos.remove', { name: entry.name })}
        </Button>
      </li>
    );
  }
  return <li>{href ? <a href={href}>{entry.name}</a> : entry.name}</li>;
}

/** Choose photos, see each one upload, and open the saved ones. */
export function PhotoPicker({ label, list, limitMessage, disabled, pathFor }: PhotoPickerProps) {
  const inputId = useId();
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    list.add(files);
  }
  return (
    <div className="lq-field-wide">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="file"
        multiple
        accept={PHOTO_CONTENT_TYPES.join(',')}
        disabled={disabled || list.full}
        onChange={choose}
      />
      {list.full ? <p role="status">{limitMessage}</p> : null}
      {list.photos.length > 0 ? (
        <ul>
          {list.photos.map((entry) => (
            <PhotoRow
              key={entry.key}
              entry={entry}
              list={list}
              href={entry.saved && entry.fileId ? (pathFor?.(entry.fileId) ?? null) : null}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
