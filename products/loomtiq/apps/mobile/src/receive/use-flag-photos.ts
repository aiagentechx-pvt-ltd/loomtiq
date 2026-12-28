import { useRef, useState } from 'react';
import { FILE_UPLOAD_MAX_BYTES, attachmentSchema, packageIssueLimits } from '@loomtiq/contracts';
import {
  FILE_TOO_LARGE_CODE,
  FieldApiError,
  FieldApiErrorKind,
  type FieldFile,
} from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';

/** A photo taken for a flag. Its number names it on the screen and stays when another is removed. */
export interface FlagPhoto {
  number: number;
  file: FieldFile;
}

/** A photo above the limit fails every time, and a sign-in that ended is no fault of the photo. */
function uploadFailureNotice(error: unknown, { number }: FlagPhoto): Notice {
  if (error instanceof FieldApiError) {
    if (error.kind === FieldApiErrorKind.signedOut) {
      return wordsNotice('floor.receive.action.signedOut');
    }
    if (error.code === FILE_TOO_LARGE_CODE) {
      return wordsNotice('floor.receive.flag.photoTooLarge', { number });
    }
  }
  return wordsNotice('floor.receive.flag.photoFailed', { number });
}

/** The photos of one flag. They stay until the flag is saved or given up, whatever fails before. */
export function useFlagPhotos() {
  const api = useFieldApi();
  const [photos, setPhotos] = useState<readonly FlagPhoto[]>([]);
  const [notice, setNotice] = useState<Notice>();
  /** The ids of the photos that the server holds: they are not uploaded again. */
  const storedIds = useRef(new Map<FieldFile, string>());

  const idOf = async (file: FieldFile) => {
    const storedId = storedIds.current.get(file);
    if (storedId !== undefined) return storedId;
    const { attachmentId } = await api.upload(file, {
      maxBytes: FILE_UPLOAD_MAX_BYTES,
      schema: attachmentSchema,
    });
    storedIds.current.set(file, attachmentId);
    return attachmentId;
  };

  /** The file ids of all photos, or nothing when one could not be uploaded: the notice names it. */
  const uploadAll = async (): Promise<string[] | undefined> => {
    setNotice(undefined);
    const fileIds: string[] = [];
    for (const photo of photos) {
      try {
        fileIds.push(await idOf(photo.file));
      } catch (error) {
        setNotice(uploadFailureNotice(error, photo));
        return undefined;
      }
    }
    return fileIds;
  };

  return {
    photos,
    notice,
    isFull: photos.length >= packageIssueLimits.photosPerIssueMax,
    add: (file: FieldFile) =>
      setPhotos((before) => [...before, { number: (before.at(-1)?.number ?? 0) + 1, file }]),
    remove: (number: number) => {
      setNotice(undefined);
      setPhotos((before) => before.filter((photo) => photo.number !== number));
    },
    clear: () => {
      setNotice(undefined);
      setPhotos([]);
      storedIds.current.clear();
    },
    uploadAll,
  };
}
