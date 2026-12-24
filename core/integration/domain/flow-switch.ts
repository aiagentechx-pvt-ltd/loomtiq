import type { Connection } from '@loomtiq/contracts';

type FlowState = Connection['flows'][number]['state'];

interface FlowSwitch {
  readonly state: FlowState;
  /** Null while the flow has never left off. */
  readonly switchedOnAt: Date | null;
}

/**
 * The switch-on instant of a flow after a switch, and whether its adapter has to be able to send it.
 * A flow that leaves off gets a new instant, because it sends only what is posted from then on. A
 * paused flow keeps its instant when it goes on again: a new one would lose the events posted during
 * the pause that intake has not read yet. Pausing a flow that is on, and switching off, must also
 * work after the adapter was removed. A flow that was never stored needs it even to stay off, so
 * that no row is made for a flow the adapter lacks.
 */
export function planFlowSwitch(
  current: FlowSwitch | undefined,
  next: { readonly state: FlowState; readonly at: Date },
): { readonly switchedOnAt: Date | null; readonly needsAdapter: boolean } {
  const leavesOff = next.state !== 'off' && (current?.state ?? 'off') === 'off';
  return {
    switchedOnAt: leavesOff ? next.at : (current?.switchedOnAt ?? null),
    needsAdapter: next.state === 'on' || leavesOff || current === undefined,
  };
}
