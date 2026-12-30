import { z } from 'zod';
import { gateStopReadPaths, gateStopReasonSchema, type GateStopReason } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { useRead } from '../lookup/use-read';

const reasonsSchema = z.array(gateStopReasonSchema);

/** The pack's reasons for a stop, and why a stop cannot be started while there are none. */
export interface StopReasons {
  reasons: readonly GateStopReason[];
  offReasonKey?: MessageKey;
  isFailed: boolean;
}

const NO_REASONS = { reasons: [], isFailed: false } as const;

export function useStopReasons(round: number): StopReasons {
  const read = useRead(gateStopReadPaths.reasons, round, reasonsSchema);
  if (read.kind === 'loading') {
    return { ...NO_REASONS, offReasonKey: 'floor.gate.stop.off.loading' };
  }
  if (read.kind === 'failed') {
    return { reasons: [], offReasonKey: 'floor.gate.stop.off.failed', isFailed: true };
  }
  if (read.value.length === 0) return { ...NO_REASONS, offReasonKey: 'floor.gate.stop.off.none' };
  return { reasons: read.value, isFailed: false };
}
