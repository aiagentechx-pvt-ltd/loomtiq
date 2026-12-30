import { useEffect, useImperativeHandle } from 'react';
import type { BarcodeCameraProps, PhotoCameraProps, TakenPhoto } from '@loomtiq/mobile-kit/device';

/** Stands in for `@loomtiq/mobile-kit/device` in the screen specs: a camera that a spec sets, and command ids that count up. */
let idCount = 0;

/** The camera on show: a spec gives it a code, as if a label were held before it. */
export const barcodeCamera: Pick<BarcodeCameraProps, 'onCode'> = { onCode: () => undefined };

export function BarcodeCamera({ onCode }: BarcodeCameraProps) {
  barcodeCamera.onCode = onCode;
  return null;
}

const PHOTO: TakenPhoto = {
  uri: 'file:///cache/photo.jpg',
  name: 'photo.jpg',
  contentType: 'image/jpeg',
  bytes: new Uint8Array([1, 2, 3]),
};
/** Every photo is a file of its own, as on a device. */
const takePhoto = (): Promise<TakenPhoto> => Promise.resolve({ ...PHOTO });
/** What the photo camera does next: whether the person allowed it, and the photo it takes. */
export const photoCamera = { allowed: true, takePhoto };

export function resetPhotoCamera(): void {
  photoCamera.allowed = true;
  photoCamera.takePhoto = takePhoto;
}

export function PhotoCamera({ ref, onReady, onRefused }: PhotoCameraProps) {
  useImperativeHandle(ref, () => ({ takePhoto: () => photoCamera.takePhoto() }), []);
  useEffect(() => {
    if (photoCamera.allowed) onReady();
    else onRefused();
    // The camera answers once, when it is drawn.
  }, []);
  return null;
}

export function newUuidV7(): string {
  idCount += 1;
  return `0190a3c4-0000-7000-8000-${String(idCount).padStart(12, '0')}`;
}

export function resetCommandIds(): void {
  idCount = 0;
}
