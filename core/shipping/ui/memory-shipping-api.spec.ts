import { describe, expect, it } from 'vitest';
import { dispatchErrors } from '@loomtiq/contracts';
import { MemoryShippingApi } from './memory-shipping-api';
import { shippingSampleIds } from './shipping-sample';

const businessDate = '2026-12-01';

const newDispatch = (commandId: string, customerReference: string) => ({
  commandId,
  businessDate,
  customerName: 'First Customer',
  customerReference,
  destination: null,
  vehicleRef: 'TRK-9',
  driverName: 'Driver',
  sealRef: null,
  lines: [{ kind: 'unit' as const, handlingUnitId: shippingSampleIds.handlingUnit }],
});

describe('memory shipping api', () => {
  it('FGD-T10 TC1 a created dispatch is ready with its number and pass, and a retry returns the same one', async () => {
    const api = new MemoryShippingApi();
    const commandId = '0199b2a0-7c31-7abc-8def-000000000093';

    const first = await api.createDispatch(newDispatch(commandId, 'CO-1'));
    const retry = await api.createDispatch(newDispatch(commandId, 'CO-1'));
    const changed = await api.createDispatch(newDispatch(commandId, 'CO-2'));

    expect(first).toEqual(retry);
    expect(changed.ok === false && changed.failure.code).toBe('idempotency_conflict');
    expect((await api.dispatches('ready')).rows).toHaveLength(1);
  });

  it('FGD-T10 TC1 gate-out ships a ready dispatch once and refuses a shipped or unknown one', async () => {
    const api = new MemoryShippingApi({ withSampleDispatches: true });
    const gateOut = (commandId: string, dispatchId: string) =>
      api.gateOut({ commandId, businessDate, dispatchId });

    const shipped = await gateOut(
      '0199b2a0-7c31-7abc-8def-000000000094',
      shippingSampleIds.readyDispatch,
    );
    const again = await gateOut(
      '0199b2a0-7c31-7abc-8def-000000000095',
      shippingSampleIds.readyDispatch,
    );
    const unknown = await gateOut(
      '0199b2a0-7c31-7abc-8def-000000000096',
      '0199b2a0-7c31-7abc-8def-000000000099',
    );

    expect(shipped.ok).toBe(true);
    expect(again.ok === false && again.failure.code).toBe(
      dispatchErrors.dispatchAlreadyShipped.code,
    );
    expect(unknown.ok === false && unknown.failure.code).toBe(dispatchErrors.dispatchNotFound.code);
    expect((await api.dispatches('ready')).rows).toHaveLength(0);
  });
});
