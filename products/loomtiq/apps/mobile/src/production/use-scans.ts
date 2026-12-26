import { useEffect, useRef, useState } from 'react';
import type { FieldApi, Reachability } from '@loomtiq/mobile-kit';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';

/** What a scan came to: how the work goes on, or why it was refused. */
export type ScanOutcome<Work> = { goOn: (now: Work) => Work } | { notice: Notice };

interface ScansInput<Work> {
  connection: Reachability;
  /** Why nothing may be scanned now, or nothing. */
  lockedBy: () => Notice | undefined;
  /** Reads what the code names. It gives every failure as a notice. */
  scan: (api: FieldApi, code: string) => Promise<ScanOutcome<Work>>;
  goOn: (next: (now: Work) => Work) => void;
  setNotice: (notice: Notice | undefined) => void;
}

/** The scans of a screen. Only the newest one's answer counts, and none once the screen is left. */
export function useScans<Work>(input: ScansInput<Work>) {
  const { connection, lockedBy, scan, goOn, setNotice } = input;
  const api = useFieldApi();
  const [lastCode, setLastCode] = useState<string>();
  /** A scan is being read, so what the screen shows is not what was scanned last. */
  const [scanning, setScanning] = useState(false);
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const refuse = (notice: Notice) => {
    scanRefused();
    setNotice(notice);
  };

  const handleScan = async (code: string) => {
    const lock = lockedBy();
    if (lock !== undefined) {
      refuse(lock);
      return;
    }
    turn.current += 1;
    const mine = turn.current;
    setLastCode(code);
    setNotice(undefined);
    if (connection === 'offline') {
      setScanning(false);
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
    setScanning(true);
    const outcome = await scan(api, code);
    if (mine !== turn.current) {
      return;
    }
    setScanning(false);
    if ('notice' in outcome) {
      refuse(outcome.notice);
      return;
    }
    scanAccepted();
    goOn(outcome.goOn);
  };

  /** The answer to a scan still on its way is dropped. */
  const dropScan = () => {
    turn.current += 1;
    setScanning(false);
  };

  return { lastCode, scanning, handleScan, dropScan };
}
