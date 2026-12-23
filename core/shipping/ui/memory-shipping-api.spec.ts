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
  deliveryNoteRef: null,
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

  it('#980 TC1 cancel turns a ready dispatch cancelled once, and a retry returns the same result', async () => {
    const api = new MemoryShippingApi({ withSampleDispatches: true });
    const command = {
      commandId: '0199b2a0-7c31-7abc-8def-000000000097',
      businessDate,
      dispatchId: shippingSampleIds.readyDispatch,
      expectedVersion: 1,
      reason: 'Wrong customer',
    };

    const first = await api.cancelDispatch(command);
    const retry = await api.cancelDispatch(command);
    const changed = await api.cancelDispatch({ ...command, reason: 'Another reason' });

    expect(first.ok && first.result.version).toBe(2);
    expect(retry).toEqual(first);
    expect(changed.ok === false && changed.failure.code).toBe('idempotency_conflict');
    expect((await api.dispatches('cancelled')).rows.map((row) => row.number)).toEqual([
      'DSP-00001',
    ]);
    expect((await api.dispatches('ready')).rows).toHaveLength(0);
  });

  it('#980 TC2 cancel refuses a shipped, a cancelled, an unknown and a changed dispatch', async () => {
    const api = new MemoryShippingApi({ withSampleDispatches: true });
    const cancel = (suffix: string, dispatchId: string, expectedVersion = 1) =>
      api.cancelDispatch({
        commandId: `0199b2a0-7c31-7abc-8def-0000000001${suffix}`,
        businessDate,
        dispatchId,
        expectedVersion,
        reason: 'Wrong customer',
      });
    const failureCode = async (attempt: ReturnType<typeof cancel>) => {
      const answer = await attempt;
      return answer.ok ? null : answer.failure.code;
    };

    expect(await failureCode(cancel('01', shippingSampleIds.shippedDispatch, 2))).toBe(
      dispatchErrors.dispatchAlreadyShipped.code,
    );
    expect(await failureCode(cancel('02', '0199b2a0-7c31-7abc-8def-000000000099'))).toBe(
      dispatchErrors.dispatchNotFound.code,
    );
    expect(await failureCode(cancel('03', shippingSampleIds.readyDispatch, 2))).toBe('WRITE-003');
    expect((await cancel('04', shippingSampleIds.readyDispatch)).ok).toBe(true);
    expect(await failureCode(cancel('05', shippingSampleIds.readyDispatch, 2))).toBe(
      dispatchErrors.dispatchCancelled.code,
    );
  });

  it('#980 TC4 gate-out refuses a cancelled dispatch', async () => {
    const api = new MemoryShippingApi({ withSampleDispatches: true });
    await api.cancelDispatch({
      commandId: '0199b2a0-7c31-7abc-8def-000000000097',
      businessDate,
      dispatchId: shippingSampleIds.readyDispatch,
      expectedVersion: 1,
      reason: 'Wrong customer',
    });

    const gated = await api.gateOut({
      commandId: '0199b2a0-7c31-7abc-8def-000000000098',
      businessDate,
      dispatchId: shippingSampleIds.readyDispatch,
    });

    expect(gated.ok === false && gated.failure.code).toBe(dispatchErrors.dispatchCancelled.code);
  });
});
