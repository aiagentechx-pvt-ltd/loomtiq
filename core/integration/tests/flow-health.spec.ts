import { flowHealth } from '../domain/flow-health';

describe('the health of a flow', () => {
  it.each([
    [{ state: 'off', isConnectionPaused: true, openErrors: 1 }, 'off'],
    [{ state: 'on', isConnectionPaused: true, openErrors: 1 }, 'paused'],
    [{ state: 'paused', isConnectionPaused: false, openErrors: 1 }, 'paused'],
    [{ state: 'on', isConnectionPaused: false, openErrors: 1 }, 'errors'],
    [{ state: 'on', isConnectionPaused: false, openErrors: 0 }, 'healthy'],
  ] as const)('#498 TC6 is told from %j as %s', (flow, health) => {
    expect(flowHealth(flow)).toBe(health);
  });
});
