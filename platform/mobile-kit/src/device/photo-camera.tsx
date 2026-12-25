import { CameraView } from 'expo-camera';
import { useImperativeHandle, useRef } from 'react';
import type { ComponentProps, ReactElement, Ref } from 'react';
import type { FieldFile } from '../api/file-upload';
import { useCameraAccess } from './use-camera-access';

/** Chosen to keep a full-size photo under the 10 MiB the files routes take: check it on each new handheld model. */
const PHOTO_QUALITY = 0.6;
const PHOTO_NAME = 'photo.jpg';
const PHOTO_CONTENT_TYPE = 'image/jpeg';

/** A photo as a file to upload, with the address on this device that shows it. */
export interface TakenPhoto extends FieldFile {
  uri: string;
}

export interface PhotoCameraHandle {
  /** Takes one photo. Rejects when the camera is not drawn, or the device could not take or read it. */
  takePhoto: () => Promise<TakenPhoto>;
}

export interface PhotoCameraProps {
  ref: Ref<PhotoCameraHandle>;
  /** Called when `takePhoto` can be used. */
  onReady: () => void;
  /** Called once when the person refused camera access. The camera is not drawn. */
  onRefused: () => void;
  style?: ComponentProps<typeof CameraView>['style'];
}

async function photoFrom(camera: CameraView | null): Promise<TakenPhoto> {
  if (camera === null) {
    throw new Error('A photo was asked for while the camera is not drawn.');
  }
  const { uri } = await camera.takePictureAsync({ quality: PHOTO_QUALITY });
  const stored = await fetch(uri);
  if (!stored.ok) {
    throw new Error(`The photo at ${uri} could not be read from the device.`);
  }
  const bytes = new Uint8Array(await stored.arrayBuffer());
  return { uri, name: PHOTO_NAME, contentType: PHOTO_CONTENT_TYPE, bytes };
}

/** A live camera for photos. The screen draws the button and calls `takePhoto`. The camera stops when this unmounts. */
export function PhotoCamera({
  ref,
  onReady,
  onRefused,
  style,
}: PhotoCameraProps): ReactElement | null {
  const camera = useRef<CameraView>(null);
  const mayDraw = useCameraAccess(onRefused);
  useImperativeHandle(ref, () => ({ takePhoto: () => photoFrom(camera.current) }), []);

  if (!mayDraw) {
    return null;
  }
  return <CameraView ref={camera} style={style} facing="back" onCameraReady={onReady} />;
}
