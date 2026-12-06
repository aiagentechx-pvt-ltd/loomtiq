import {
  purchasingCommandErrors,
  type GoodsReceiptDetail,
  type RecordUnloadingInput,
  type Unloading,
  type UnloadingResult,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import { fail, type Person } from './memory-receiving-helpers';

const MILLISECONDS_PER_SECOND = 1000;

type UnloadingState = Unloading['state'];
type UnloadingAction = RecordUnloadingInput['action'];

const moves: Record<UnloadingState, Partial<Record<UnloadingAction, UnloadingState>>> = {
  not_started: { start: 'running' },
  running: { pause: 'paused', complete: 'completed' },
  paused: { resume: 'running', complete: 'completed' },
  completed: {},
};

type Recorded =
  | { ok: true; receipt: GoodsReceiptDetail; result: UnloadingResult }
  | { ok: false; failure: WriteFailureBody };

/** The receipt after one unloading action at `now`, or the refusal the server would give. */
export function recordUnloadingOn(args: {
  receipt: GoodsReceiptDetail;
  input: RecordUnloadingInput;
  by: Person;
  now: Date;
}): Recorded {
  const { receipt, input, by, now } = args;
  const before = receipt.unloading;
  const state = moves[before.state][input.action];
  if (receipt.status !== 'draft' || !state) {
    return fail(purchasingCommandErrors.unloadingNotAllowed, 'action');
  }
  const stretchSeconds = before.runningSince
    ? Math.floor((now.getTime() - Date.parse(before.runningSince)) / MILLISECONDS_PER_SECOND)
    : 0;
  const unloading: Unloading = {
    state,
    workedSeconds: before.workedSeconds + stretchSeconds,
    runningSince: state === 'running' ? now.toISOString() : null,
    events: [
      ...before.events,
      { action: input.action, at: now.toISOString(), reason: input.reason, by },
    ],
  };
  return {
    ok: true,
    receipt: { ...receipt, unloading },
    result: {
      commandId: input.commandId,
      goodsReceiptId: receipt.id,
      state,
      workedSeconds: unloading.workedSeconds,
    },
  };
}
