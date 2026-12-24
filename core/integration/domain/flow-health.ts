import type { Connection, Health } from '@loomtiq/contracts';

type FlowState = Connection['flows'][number]['state'];
type FlowHealth = Health['rows'][number]['flows'][number]['health'];

/** The first that holds: a flow that is off, a pause of the flow or of its connection, open errors. */
export function flowHealth(flow: {
  readonly state: FlowState;
  readonly isConnectionPaused: boolean;
  readonly openErrors: number;
}): FlowHealth {
  if (flow.state === 'off') {
    return 'off';
  }
  if (flow.isConnectionPaused || flow.state === 'paused') {
    return 'paused';
  }
  return flow.openErrors > 0 ? 'errors' : 'healthy';
}
