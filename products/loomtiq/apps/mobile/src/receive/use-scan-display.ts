import { useState } from 'react';
import type { ReceivedPackages } from '@loomtiq/contracts';
import { scanRefused } from '@loomtiq/mobile-ui';
import type { Notice } from '../commands/send-failure';

/** What the last scan found, shown as a card. */
export interface ScanFound {
  code: string;
  found: ReceivedPackages['rows'][number] | undefined;
}

/**
 * What the screen shows about the scans: the last one, its notice, the pallet it went on, a pallet
 * just closed, and the unit count the server answered with (kept until a newer read replaces it).
 */
export function useScanDisplay() {
  const [scan, setScan] = useState<ScanFound>();
  const [lastCode, setLastCode] = useState<string>();
  const [cameraRefused, setCameraRefused] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [recordedOn, setRecordedOn] = useState<{ packageId: string; palletCode: string }>();
  const [answeredCount, setAnsweredCount] = useState<{ palletCode: string; unitCount: number }>();
  const [closed, setClosed] = useState<{ palletCode: string; unitCount: number }>();
  return {
    scan,
    lastCode,
    cameraRefused,
    notice,
    recordedOn,
    closed,
    answeredCount,
    setAnsweredCount,
    setRecordedOn,
    setClosed,
    setNotice,
    onCameraRefused: () => setCameraRefused(true),
    /** A new scan starts: what the last one showed is gone. */
    begin: (code: string, found: ScanFound['found']) => {
      setLastCode(code);
      setCameraRefused(false);
      setNotice(undefined);
      setClosed(undefined);
      setRecordedOn(undefined);
      setScan(found === undefined ? undefined : { code, found });
    },
    showNotOnDelivery: (code: string) => setScan({ code, found: undefined }),
    refuse: (next: Notice) => {
      scanRefused();
      setNotice(next);
    },
  };
}
