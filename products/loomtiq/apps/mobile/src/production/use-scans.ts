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
  /** What stays after a scan that was refused, so that nothing scanned before it can be sent for it. */
  afterRefusedScan: (now: Work) => Work;
  setNotice: (notice: Notice | undefined) => void;
}

/** Whether a scan is being read, and whether its answer is still wanted when it comes. */
function useReading() {
  /** While it is true, what the screen shows is not what was scanned last. */
  const [scanning, setScanning] = useState(false);
  /** Tells it at once, because two scans can come before the screen draws again. */
  const isReading = useRef(false);
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const show = (next: boolean) => {
    turn.current += 1;
    isReading.current = next;
    setScanning(next);
  };
  const startReading = () => {
    show(true);
    const mine = turn.current;
    return () => mine === turn.current;
  };
  /** The answer to a scan still on its way is dropped. */
  const stopReading = () => show(false);
  return { scanning, isReading, startReading, stopReading };
}

/** The scans of a screen, one at a time. The answer to a scan is dropped once the screen is left. */
export function useScans<Work>(input: ScansInput<Work>) {
  const { connection, lockedBy, scan, goOn, afterRefusedScan, setNotice } = input;
  const api = useFieldApi();
  const [lastCode, setLastCode] = useState<string>();
  const { scanning, isReading, startReading, stopReading } = useReading();

  const refuse = (notice: Notice) => {
    scanRefused();
    setNotice(notice);
    goOn(afterRefusedScan);
  };

  const handleScan = async (code: string) => {
    const lock = lockedBy();
    if (lock !== undefined) {
      scanRefused();
      setNotice(lock);
      return;
    }
    if (isReading.current) {
      // Which of the two the operator goes on with is not known, so neither is taken.
      stopReading();
      refuse(wordsNotice('production.off.scannedTooSoon', { code }));
      return;
    }
    setLastCode(code);
    setNotice(undefined);
    if (connection === 'offline') {
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
    const isStillWanted = startReading();
    const outcome = await scan(api, code);
    if (!isStillWanted()) {
      return;
    }
    stopReading();
    if ('notice' in outcome) {
      refuse(outcome.notice);
      return;
    }
    scanAccepted();
    goOn(outcome.goOn);
  };

  return { lastCode, scanning, handleScan, dropScan: stopReading };
}
