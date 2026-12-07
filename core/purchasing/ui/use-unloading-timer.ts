import { useEffect, useRef, useState } from 'react';
import type { RecordUnloadingInput, Unloading } from '@loomtiq/contracts';
import { branchPlainDate, newCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { PurchasingReceivingApi } from './purchasing-read-api';

type UnloadingAction = RecordUnloadingInput['action'];

const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

const notStarted: Unloading = {
  state: 'not_started',
  workedSeconds: 0,
  runningSince: null,
  events: [],
};

/** The server's worked seconds plus the running stretch it has not yet counted. */
function workedSecondsAt(unloading: Unloading, nowMs: number): number {
  if (unloading.state !== 'running' || unloading.runningSince === null) {
    return unloading.workedSeconds;
  }
  const stretchMs = Math.max(0, nowMs - Date.parse(unloading.runningSince));
  return unloading.workedSeconds + Math.floor(stretchMs / MILLISECONDS_PER_SECOND);
}

export function formatDuration(totalSeconds: number): string {
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE) % MINUTES_PER_HOUR;
  const hours = Math.floor(totalSeconds / (SECONDS_PER_MINUTE * MINUTES_PER_HOUR));
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

/** The worked time for display, ticking each second while the timer runs. */
export function useWorkedSeconds(unloading: Unloading): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const running = unloading.state === 'running';
  useEffect(() => {
    if (!running) return undefined;
    setNowMs(Date.now());
    const tick = setInterval(() => setNowMs(Date.now()), MILLISECONDS_PER_SECOND);
    return () => clearInterval(tick);
  }, [running, unloading.runningSince]);
  return workedSecondsAt(unloading, nowMs);
}

export interface UnloadingTimer {
  unloading: Unloading;
  busy: boolean;
  error: string | null;
  run: (action: UnloadingAction, reason?: string) => Promise<void>;
}

/**
 * Sends unloading actions for the receipt's draft. The first action saves the draft. A retry
 * of the same action keeps its command id, so the server counts it once.
 */
export function useUnloadingTimer(args: {
  api: PurchasingReceivingApi;
  goodsReceiptId: string | null;
  saveDraft: () => Promise<string | null>;
  /** The unloading an open draft already holds. */
  initialUnloading?: Unloading;
}): UnloadingTimer {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [unloading, setUnloading] = useState(args.initialUnloading ?? notStarted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intent = useRef<{ key: string; commandId: string } | null>(null);
  const sending = useRef(false);

  async function send(goodsReceiptId: string, action: UnloadingAction, reason: string | null) {
    const key = `${goodsReceiptId}:${action}:${reason ?? ''}`;
    const commandId = intent.current?.key === key ? intent.current.commandId : newCommandId();
    intent.current = { key, commandId };
    const result = await args.api.recordUnloading({
      commandId,
      businessDate: branchPlainDate(new Date(), timeZone),
      goodsReceiptId,
      action,
      reason,
    });
    if (!result.ok) {
      setError(result.failure.message);
      return;
    }
    intent.current = null;
    const receipt = await args.api.goodsReceipt(goodsReceiptId);
    if (!receipt) {
      setError(t('purchasing.unloading.failed'));
      return;
    }
    setUnloading(receipt.unloading);
  }

  async function run(action: UnloadingAction, reason?: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const goodsReceiptId = args.goodsReceiptId ?? (await args.saveDraft());
      if (goodsReceiptId) await send(goodsReceiptId, action, reason?.trim() || null);
    } catch {
      setError(t('purchasing.unloading.failed'));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return { unloading, busy, error, run };
}
