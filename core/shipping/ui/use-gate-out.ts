import { useRef, useState } from 'react';
import {
  dispatchErrors,
  type DispatchSheet,
  type RecordDispatchGateOutInput,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { isAlreadySaved, type WriteFailureBody } from '@loomtiq/write/envelope';
import { lifeRefusalWords } from './life-refusal-words';
import type { ShippingApi } from './shipping-api';

export type GateOutApi = Pick<ShippingApi, 'lookupDispatch' | 'gateOut'>;

/** What the newest scan found: a dispatch shows under the scan box, a problem above it. */
type Scanned =
  | { kind: 'none' }
  | { kind: 'found'; sheet: DispatchSheet }
  | { kind: 'missing' }
  | { kind: 'lookupFailed'; code: string };

const refusalWords: Readonly<Record<string, MessageKey>> = {
  [dispatchErrors.dispatchStockGone.code]: 'shipping.gateOut.error.stockGone',
  [dispatchErrors.dispatchUnitChanged.code]: 'shipping.gateOut.error.unitChanged',
  [dispatchErrors.dispatchPlaceCounting.code]: 'shipping.gateOut.error.placeCounting',
  [dispatchErrors.dispatchAlreadyShipped.code]: 'shipping.gateOut.error.alreadyShipped',
  [dispatchErrors.dispatchCancelled.code]: 'shipping.gateOut.cancelled',
};

/** What a code finds: its dispatch, nothing, or a failed lookup. */
async function lookUp(api: GateOutApi, code: string): Promise<Scanned> {
  try {
    const sheet = await api.lookupDispatch(code);
    return sheet === null ? { kind: 'missing' } : { kind: 'found', sheet };
  } catch {
    return { kind: 'lookupFailed', code };
  }
}

/**
 * The card for the newest scan. A scan clears the card at once, and an answer that is not for the
 * newest scan is dropped, so a slow lookup never shows its dispatch under a later scan.
 */
function useScanned(api: GateOutApi, isLocked: boolean, onScanStart: () => void) {
  const [scanned, setScanned] = useState<Scanned>({ kind: 'none' });
  const newestScan = useRef(0);

  /** False when a gate-out is on its way or held: the card must not be swapped under it. */
  async function scan(code: string): Promise<boolean> {
    if (isLocked) {
      return false;
    }
    newestScan.current += 1;
    const thisScan = newestScan.current;
    // At the start: a late answer of an older scan must not erase a newer message.
    onScanStart();
    setScanned({ kind: 'none' });
    const found = await lookUp(api, code);
    if (thisScan === newestScan.current) {
      setScanned(found);
    }
    return true;
  }

  return { scanned, scan };
}

/** The instant a dispatch was gated out, kept with its id so it never shows on another card. */
interface Recorded {
  dispatchId: string;
  at: string;
}

/** The instant recorded for the card on show; null for any other card. */
function recordedAt(scanned: Scanned, recorded: Recorded | null): string | null {
  return scanned.kind === 'found' && recorded?.dispatchId === scanned.sheet.dispatchId
    ? recorded.at
    : null;
}

/** Why the last gate-out did not go through. */
interface GateFailure {
  words: string;
  /** Grows with each failure, so the same words a second time still count as news. */
  sequence: number;
}

function useGateFailure() {
  const [failure, setFailure] = useState<GateFailure | null>(null);
  return {
    failure,
    fail: (words: string) => setFailure((last) => ({ words, sequence: (last?.sequence ?? 0) + 1 })),
    clearFailure: () => setFailure(null),
  };
}

/** The text typed but not entered, and a key whose change mounts the scan box anew. */
function useScanBox() {
  const [focusKey, setFocusKey] = useState(0);
  const [pendingText, setPendingText] = useState('');
  return {
    focusKey,
    pendingText,
    setPendingText,
    /** The new box takes the focus, and drops half-typed text. */
    focusScanBox: () => {
      setPendingText('');
      setFocusKey((key) => key + 1);
    },
  };
}

/** The gate-out of a dispatch, dated today at the branch, with one id until its answer is known. */
function useGateOutCommand() {
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  return {
    commandFor: (dispatchId: string): RecordDispatchGateOutInput => ({
      commandId: ids.commandIdFor(dispatchId),
      businessDate: branchPlainDate(new Date(), timeZone),
      dispatchId,
    }),
    finishCommand: ids.finish,
  };
}

type Messages = ReturnType<typeof useMessages>;

/** The words for a refusal: ours for the ones the guard can act on, the server's for the rest. */
function refusalText(failure: WriteFailureBody, t: Messages): string {
  const words = refusalWords[failure.code];
  return words === undefined ? (lifeRefusalWords(failure, t) ?? failure.message) : t(words);
}

/**
 * What the guard has scanned and the one gate-out command that sends it. While a result is not
 * known (`held`), the scan box is locked and the next press sends the held command again, with its
 * id and its business date.
 */
export function useGateOut(api: GateOutApi) {
  const t = useMessages();
  const { commandFor, finishCommand } = useGateOutCommand();
  const { held, send, notJudgedWords } = useHeldCommand<RecordDispatchGateOutInput>();
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const { focusKey, pendingText, setPendingText, focusScanBox } = useScanBox();
  const { failure, fail, clearFailure } = useGateFailure();
  const [isBusy, setIsBusy] = useState(false);
  const isLocked = isBusy || held !== null;
  const { scanned, scan } = useScanned(api, isLocked, clearFailure);

  /** Looks a code up again; its button goes away at once, so the focus moves to the scan box. */
  async function retryLookup(code: string) {
    focusScanBox();
    await scan(code);
  }

  async function confirm() {
    if (isBusy || scanned.kind !== 'found') {
      return;
    }
    // Text typed in the scan box without Enter is not a code: a half-read scan must not go on.
    if (pendingText !== '') {
      fail(t('shipping.gateOut.error.notEntered', { code: pendingText }));
      return;
    }
    const command = held ?? commandFor(scanned.sheet.dispatchId);
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.gateOut(sent));
      finishCommand();
      if (outcome.ok) {
        clearFailure();
        setRecorded({ dispatchId: command.dispatchId, at: outcome.result.shippedAt });
        focusScanBox();
        return;
      }
      fail(refusalText(outcome.failure, t));
      if (held !== null) {
        // Try again is gone with a judged answer, and the focus must not go with it.
        focusScanBox();
      }
    } catch (error) {
      fail(notJudgedWords(error));
      if (held !== null && isAlreadySaved(error)) {
        focusScanBox();
      }
    } finally {
      setIsBusy(false);
    }
  }

  return {
    scanned,
    shippedAt: recordedAt(scanned, recorded),
    focusKey,
    failure,
    isBusy,
    isLocked,
    /** An unknown result: pressing again sends the same command. */
    canRetry: held !== null,
    scan,
    retryLookup,
    setPendingText,
    confirm,
  };
}
