import { CameraView, useCameraPermissions } from 'expo-camera';
import type { BarcodeType } from 'expo-camera';
import { useEffect, useMemo, useRef } from 'react';
import type { ComponentProps, ReactElement } from 'react';
import { createRepeatGuard } from '../scan/repeat-guard';

/** The label kinds the floor reads: QR, Code 128 and DataMatrix. */
const BARCODE_TYPES: BarcodeType[] = ['qr', 'code128', 'datamatrix'];

export interface BarcodeCameraProps {
  /** Called once per read: the same code held in front of the camera is not reported again within the repeat window. */
  onCode: (code: string) => void;
  /** Called when the person refused camera access. The camera is not drawn. */
  onRefused: () => void;
  style?: ComponentProps<typeof CameraView>['style'];
}

/** A live camera that reports each barcode once. The camera stops when this unmounts. */
export function BarcodeCamera({
  onCode,
  onRefused,
  style,
}: BarcodeCameraProps): ReactElement | null {
  const [permission, requestPermission] = useCameraPermissions();
  const asked = useRef(false);
  const guard = useMemo(() => createRepeatGuard(), []);
  const refused = permission !== null && !permission.granted && !permission.canAskAgain;

  useEffect(() => {
    if (permission === null || permission.granted || !permission.canAskAgain || asked.current) {
      return;
    }
    asked.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  useEffect(() => {
    if (refused) {
      onRefused();
    }
  }, [refused, onRefused]);

  if (!permission?.granted) {
    return null;
  }
  return (
    <CameraView
      style={style}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
      onBarcodeScanned={(read) => {
        if (guard.shouldReport(read.data, Date.now())) {
          onCode(read.data);
        }
      }}
    />
  );
}
