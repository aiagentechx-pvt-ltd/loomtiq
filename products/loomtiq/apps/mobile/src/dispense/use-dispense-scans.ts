import { useState, type RefObject } from 'react';
import type { ProductionOrder } from '@loomtiq/contracts';
import type { FieldApi, Reachability } from '@loomtiq/mobile-kit';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { scanFailureNotice } from '../putaway/putaway-notices';
import { orderFailureNotice, stockScanNotice } from './dispense-notices';
import { readOrderInWork, scanStock } from './dispense-reads';
import { NOTHING_SCANNED, withScannedStock, type DispenseWork } from './dispense-steps';

/** What a scan came to: the work after it, or why it was refused. */
type ScanOutcome = { work: DispenseWork } | { notice: Notice };

async function scanOrder(api: FieldApi, code: string): Promise<ScanOutcome> {
  try {
    const order = await readOrderInWork(api, code);
    return order === undefined
      ? { notice: wordsNotice('production.dispense.orderNotFound', { number: code }) }
      : { work: { ...NOTHING_SCANNED, order } };
  } catch (error) {
    return { notice: orderFailureNotice(error) };
  }
}

async function scanForOrder(
  api: FieldApi,
  order: ProductionOrder,
  code: string,
): Promise<ScanOutcome> {
  try {
    const scan = await scanStock(api, order, code);
    return scan.kind === 'found'
      ? { work: withScannedStock({ ...NOTHING_SCANNED, order }, scan.scanned) }
      : { notice: stockScanNotice(scan.kind, code) };
  } catch (error) {
    return { notice: scanFailureNotice(error) };
  }
}

interface ScansInput {
  work: DispenseWork;
  setWork: (work: DispenseWork) => void;
  setNotice: (notice: Notice | undefined) => void;
  connection: Reachability;
  /** Why nothing may be scanned now, or nothing. */
  lockedBy: () => Notice | undefined;
  /** Counts scans, sends and leaving the screen: only the newest scan's answer counts. */
  turn: RefObject<number>;
}

/** The scans of a dispensing: the order first, then the stock. A scan of other stock replaces the first. */
export function useDispenseScans(input: ScansInput) {
  const { work, setWork, setNotice, connection, lockedBy, turn } = input;
  const api = useFieldApi();
  const [lastCode, setLastCode] = useState<string>();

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
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
    const outcome =
      work.order === undefined
        ? await scanOrder(api, code)
        : await scanForOrder(api, work.order, code);
    if (mine !== turn.current) {
      return;
    }
    if ('notice' in outcome) {
      refuse(outcome.notice);
      return;
    }
    scanAccepted();
    setWork(outcome.work);
  };

  return { lastCode, handleScan };
}
