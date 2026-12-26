import { useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { ProductionOrder } from '@loomtiq/contracts';
import type { FieldApi, Reachability } from '@loomtiq/mobile-kit';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { scanFailureNotice } from '../putaway/putaway-notices';
import { orderFailureNotice, stockScanNotice } from './dispense-notices';
import { readOrderInWork, scanStock } from './dispense-reads';
import {
  NOTHING_SCANNED,
  withScannedStock,
  withoutStock,
  type DispenseWork,
} from './dispense-steps';

/** What a scan came to: how the work goes on, or why it was refused. */
type ScanOutcome = { goOn: (now: DispenseWork) => DispenseWork } | { notice: Notice };

async function scanOrder(api: FieldApi, code: string): Promise<ScanOutcome> {
  try {
    const order = await readOrderInWork(api, code);
    return order === undefined
      ? { notice: wordsNotice('production.dispense.orderNotFound', { number: code }) }
      : { goOn: () => ({ ...NOTHING_SCANNED, order }) };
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
      ? { goOn: (now) => withScannedStock(now, scan.scanned) }
      : { notice: stockScanNotice(scan.kind, code) };
  } catch (error) {
    return { notice: scanFailureNotice(error) };
  }
}

interface ScansInput {
  work: DispenseWork;
  setWork: Dispatch<SetStateAction<DispenseWork>>;
  setNotice: (notice: Notice | undefined) => void;
  connection: Reachability;
  /** Why nothing may be scanned now, or nothing. */
  lockedBy: () => Notice | undefined;
  /** Counts scans, starting over and leaving the screen: only the newest scan's answer counts. */
  turn: RefObject<number>;
}

/** The scans of a dispensing: the order first, then the stock. The next scan of stock replaces the last one. */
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
    // Until the answer comes nothing can be sent: the stock on the screen is not the one just scanned.
    setWork(withoutStock);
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
    setWork(outcome.goOn);
  };

  return { lastCode, handleScan };
}
