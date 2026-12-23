import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import type { FloorPerson } from '@loomtiq/mobile-kit';
import { BarcodeCamera } from '@loomtiq/mobile-kit/device';
import {
  FieldCard,
  MessageText,
  ScanCatcher,
  ViewfinderCard,
  scanAccepted,
  scanRefused,
} from '@loomtiq/mobile-ui';
import { useAnnouncement } from '../language/use-announcement';
import { readBadge } from './badge-code';

export interface BadgeScanCardProps {
  /** The device's policy: whether a badge may hold just the employee code. */
  codePinAllowed: boolean;
  /** Called once, with the person the first good badge names. To read another badge, mount the card again. */
  onPerson: (person: FloorPerson) => void;
}

function BadgeProblem({ messageKey }: { messageKey: MessageKey }) {
  useAnnouncement(messageKey);
  return (
    <FieldCard tone="error">
      <MessageText messageKey={messageKey} />
    </FieldCard>
  );
}

/**
 * "Scan your ID badge": the camera or a hand scanner reads the badge. The code is never shown, and a
 * code that is no badge is ignored without a word, so a stranger learns nothing from the screen.
 */
export function BadgeScanCard({ codePinAllowed, onPerson }: BadgeScanCardProps) {
  const [cameraRefused, setCameraRefused] = useState(false);
  const [badgeNotAllowed, setBadgeNotAllowed] = useState(false);
  // The camera and the scanner can read the same badge at once, before the card goes.
  const handedOn = useRef(false);

  const takeCode = (scannedText: string) => {
    if (handedOn.current) {
      return;
    }
    // The camera gives the raw text, which can end in a line break.
    const reading = readBadge(scannedText.trim(), { codePinAllowed });
    switch (reading.kind) {
      case 'person':
        handedOn.current = true;
        scanAccepted();
        onPerson(reading.person);
        return;
      case 'notAllowed':
        scanRefused();
        setBadgeNotAllowed(true);
        return;
      case 'notABadge':
        // Silent on purpose: see above.
        return;
    }
  };

  return (
    <>
      <ViewfinderCard>
        <BarcodeCamera
          barcodeTypes={['qr']}
          onCode={takeCode}
          onRefused={() => setCameraRefused(true)}
          style={StyleSheet.absoluteFill}
        />
      </ViewfinderCard>
      <ScanCatcher onScan={takeCode} />
      {cameraRefused && <BadgeProblem messageKey="floor.badge.cameraRefused" />}
      {badgeNotAllowed && <BadgeProblem messageKey="floor.badge.notAllowed" />}
    </>
  );
}
