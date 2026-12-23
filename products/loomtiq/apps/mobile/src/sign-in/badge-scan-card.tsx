import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import type { FloorPerson } from '@loomtiq/mobile-kit';
import { BarcodeCamera } from '@loomtiq/mobile-kit/device';
import {
  MessageText,
  ScanCatcher,
  ViewfinderCard,
  scanAccepted,
  scanRefused,
} from '@loomtiq/mobile-ui';
import { readBadge } from './badge-code';

export interface BadgeScanCardProps {
  /** The device's policy: whether a badge may hold just the employee code. */
  codePinAllowed: boolean;
  /** Called once, with the person the first good badge names. */
  onPerson: (person: FloorPerson) => void;
}

/**
 * "Scan your ID badge": the camera or a hand scanner reads the badge. The code is never shown, and a
 * code that is no badge is ignored without a word, so a stranger learns nothing from the screen.
 */
export function BadgeScanCard({ codePinAllowed, onPerson }: BadgeScanCardProps) {
  const [problemKey, setProblemKey] = useState<MessageKey>();
  // The camera and the scanner can read the same badge at once, before the card goes.
  const handedOn = useRef(false);

  const takeCode = (code: string) => {
    if (handedOn.current) {
      return;
    }
    const reading = readBadge(code, codePinAllowed);
    if (reading.kind === 'person') {
      handedOn.current = true;
      scanAccepted();
      onPerson(reading.person);
      return;
    }
    if (reading.kind === 'notAllowed') {
      scanRefused();
      setProblemKey('floor.badge.notAllowed');
    }
  };

  return (
    <>
      <ViewfinderCard>
        <BarcodeCamera
          barcodeTypes={['qr']}
          onCode={takeCode}
          onRefused={() => setProblemKey('floor.badge.cameraRefused')}
          style={StyleSheet.absoluteFill}
        />
      </ViewfinderCard>
      <ScanCatcher onScan={takeCode} />
      {problemKey !== undefined && <MessageText messageKey={problemKey} />}
    </>
  );
}
