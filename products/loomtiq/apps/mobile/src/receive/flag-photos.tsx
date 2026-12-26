import { useRef, useState } from 'react';
import type { MessageKey } from '@loomtiq/i18n';
import type { FieldFile } from '@loomtiq/mobile-kit';
import { PhotoCamera, type PhotoCameraHandle } from '@loomtiq/mobile-kit/device';
import { FieldButton, MessageText, PickRow, useMobileUi } from '@loomtiq/mobile-ui';
import type { FlagPhoto } from './use-flag-photos';

const CAMERA_HEIGHT = 240;

interface PhotoTakerProps {
  onTaken: (photo: FieldFile) => void;
  onRefused: () => void;
  close: () => void;
}

/** The camera for one photo. It can't be closed while the photo is being taken, so none is lost. */
export function PhotoTaker({ onTaken, onRefused, close }: PhotoTakerProps) {
  const camera = useRef<PhotoCameraHandle>(null);
  const takingNow = useRef(false);
  const [state, setState] = useState<'starting' | 'ready' | 'taking'>('starting');
  const [failed, setFailed] = useState(false);

  const take = async () => {
    if (camera.current === null || takingNow.current) return;
    takingNow.current = true;
    setState('taking');
    setFailed(false);
    try {
      onTaken(await camera.current.takePhoto());
    } catch {
      // The device could not take or read the photo. The worker is told, and the camera stays open.
      setFailed(true);
      setState('ready');
    } finally {
      takingNow.current = false;
    }
  };

  const takeOffKey: Record<typeof state, MessageKey | undefined> = {
    starting: 'floor.receive.flag.off.cameraStarting',
    ready: undefined,
    taking: 'floor.receive.flag.off.taking',
  };
  return (
    <>
      <PhotoCamera
        ref={camera}
        onReady={() => setState('ready')}
        onRefused={onRefused}
        style={{ height: CAMERA_HEIGHT }}
      />
      {failed && <MessageText messageKey="floor.receive.flag.photoNotTaken" />}
      <FieldButton
        labelKey="floor.receive.flag.photoTake"
        tone="primary"
        onPress={() => void take()}
        offReasonKey={takeOffKey[state]}
      />
      {state !== 'taking' && (
        <FieldButton labelKey="floor.receive.flag.photoClose" onPress={close} />
      )}
    </>
  );
}

/** The photos taken for the flag: a press removes one. */
export function PhotoRows({
  photos,
  remove,
}: {
  photos: readonly FlagPhoto[];
  remove: (number: number) => void;
}) {
  const { t } = useMobileUi();
  return photos.map(({ number }) => (
    <PickRow
      key={number}
      text={t('floor.receive.flag.photo', { number })}
      supportText={t('floor.receive.flag.photoRemove')}
      onPress={() => remove(number)}
    />
  ));
}
