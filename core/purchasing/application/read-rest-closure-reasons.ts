import { restClosureReasonsSchema, type RestClosureReasons } from '@loomtiq/contracts';
import type { PurchasingPorts } from './ports';

/** The reasons to close what is still expected, in the edition pack's order. Empty when the host wires none. */
export function readRestClosureReasons(
  ports: Pick<PurchasingPorts, 'restClosureReasons'>,
): RestClosureReasons {
  return restClosureReasonsSchema.parse({ rows: ports.restClosureReasons?.() ?? [] });
}
