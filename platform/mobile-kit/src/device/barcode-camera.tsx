import { CameraView } from 'expo-camera';
import type { BarcodeType } from 'expo-camera';
import { useState } from 'react';
import type { ComponentProps, ReactElement } from 'react';
import { createRepeatGuard } from '../scan/repeat-guard';
import { useCameraAccess } from './use-camera-access';

/** The label kinds the floor reads: QR, Code 128 and DataMatrix. */
const FLOOR_BARCODE_TYPES: BarcodeType[] = ['qr', 'code128', 'datamatrix'];

export interface BarcodeCameraProps {
  /** Called once per read: the same code held in front of the camera is not reported again within the repeat window. */
  onCode: (code: string) => void;
  /** Called once when the person refused camera access. The camera is not drawn. */
  onRefused: () => void;
  /** The label kinds to read; every kind the floor uses when absent. */
  barcodeTypes?: BarcodeType[];
  style?: ComponentProps<typeof CameraView>['style'];
}

/** A live camera that reports each barcode once. The camera stops when this unmounts. */
export function BarcodeCamera({
  onCode,
  onRefused,
  barcodeTypes = FLOOR_BARCODE_TYPES,
  style,
}: BarcodeCameraProps): ReactElement | null {
  const [guard] = useState(createRepeatGuard);
  const mayDraw = useCameraAccess(onRefused);

  if (!mayDraw) {
    return null;
  }
  return (
    <CameraView
      style={style}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes }}
      onBarcodeScanned={(read) => {
        // `raw` keeps the group separator (ASCII 29) that INV-FA01 uses to recognise a GS1 scan; ML Kit's
        // display value (`data`) may drop it. The field app is Android-only.
        const code = read.raw ?? read.data;
        if (guard.shouldReport(code, Date.now())) {
          onCode(code);
        }
      }}
    />
  );
}
