import { gateStopReasonSchema, type GateStopReason } from '@loomtiq/contracts';
import { z } from 'zod';
import type { GatePorts } from './ports';

/** The pack's reasons to stop a vehicle, in its order. A reason without words shows its code. */
export function readStopReasons(
  ports: Pick<GatePorts, 'stopReasons' | 'stopReasonLabels'>,
): GateStopReason[] {
  const reasons = ports.stopReasons?.() ?? [];
  return z.array(gateStopReasonSchema).parse(
    reasons.map(({ code, noteRequired }) => ({
      code,
      label: ports.stopReasonLabels?.get(code) ?? code,
      noteRequired,
    })),
  );
}
