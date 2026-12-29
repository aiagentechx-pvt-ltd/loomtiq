import { describe, expect, it, vi } from 'vitest';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import { dispatchErrors, dispatchPaths, createDispatchSchema } from '@loomtiq/contracts';
import { httpShippingApi } from './http-shipping-api';
import { MemoryShippingApi } from './memory-shipping-api';
import { shippingSampleIds, shippingSamplePassCode } from './shipping-sample';

const businessDate = '2026-12-01';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const newDispatch = (commandId: string) =>
  createDispatchSchema.parse({
    commandId,
    businessDate,
    customerName: 'First Customer',
    customerReference: 'CO-1003',
    vehicleRef: 'TRK-9',
    driverName: 'Driver',
    lines: [{ kind: 'unit', handlingUnitId: shippingSampleIds.handlingUnit }],
  });

describe('http shipping api', () => {
  it('FGD-T10 TC3 reads the list with its status, one dispatch and a lookup from the contract paths', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const readyList = await memory.dispatches('ready');
    const sheet = await memory.dispatch(shippingSampleIds.readyDispatch);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: readyList }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: await memory.dispatches() }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: sheet }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'dispatch_not_found', message: 'x' }, 404));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { dispatch: sheet } }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { dispatch: null } }));
    const api = httpShippingApi(fetchImpl);

    expect((await api.dispatches('ready')).rows.map((row) => row.number)).toEqual(['DSP-00001']);
    expect((await api.dispatches()).rows).toHaveLength(2);
    expect((await api.dispatch(shippingSampleIds.readyDispatch))?.number).toBe('DSP-00001');
    expect(await api.dispatch(shippingSampleIds.shippedDispatch)).toBeNull();
    expect((await api.lookupDispatch(shippingSamplePassCode))?.passNumber).toBe('GP-00001');
    expect(await api.lookupDispatch('DSP-99999')).toBeNull();

    const paths = fetchImpl.mock.calls.map((call) => call[0]);
    expect(paths).toEqual([
      `${dispatchPaths.list}?status=ready`,
      dispatchPaths.list,
      dispatchPaths.sheet.replace('{dispatchId}', shippingSampleIds.readyDispatch),
      dispatchPaths.sheet.replace('{dispatchId}', shippingSampleIds.shippedDispatch),
      `${dispatchPaths.lookup}?code=${shippingSamplePassCode}`,
      `${dispatchPaths.lookup}?code=DSP-99999`,
    ]);
  });

  it('FGD-T10 TC3 posts create and gate-out to their paths and keeps the code of a 422', async () => {
    const commandId = '0199b2a0-7c31-7abc-8def-000000000090';
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          dispatchId: shippingSampleIds.readyDispatch,
          number: 'DSP-00003',
          passNumber: 'GP-00003',
          passCode: shippingSamplePassCode,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(reply(dispatchErrors.dispatchAlreadyShipped, 422));
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId: '0199b2a0-7c31-7abc-8def-000000000091',
          dispatchId: shippingSampleIds.readyDispatch,
          shipMovementIds: [shippingSampleIds.shipMovement],
          shippedAt: '2026-12-01T09:00:00.000Z',
        },
      }),
    );
    const api = httpShippingApi(fetchImpl);

    const created = await api.createDispatch(newDispatch(commandId));
    const refused = await api.gateOut({
      commandId: '0199b2a0-7c31-7abc-8def-000000000092',
      businessDate,
      dispatchId: shippingSampleIds.shippedDispatch,
    });
    const shipped = await api.gateOut({
      commandId: '0199b2a0-7c31-7abc-8def-000000000091',
      businessDate,
      dispatchId: shippingSampleIds.readyDispatch,
    });

    expect(created.ok && created.result.number).toBe('DSP-00003');
    expect(refused).toEqual({
      ok: false,
      failure: {
        code: dispatchErrors.dispatchAlreadyShipped.code,
        message: dispatchErrors.dispatchAlreadyShipped.message,
      },
    });
    expect(shipped.ok).toBe(true);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      dispatchPaths.create,
      dispatchPaths.gateOut,
      dispatchPaths.gateOut,
    ]);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
  });

  it.each([
    ['a gateway timeout', () => new Response('<html>504</html>', { status: 504 })],
    ['a 500 with no code', () => reply({}, 500)],
    ['a sign-in that ended', () => reply({ code: 'AUTH-007', message: 'Session ended.' }, 401)],
  ])(
    'FGD-T10 TC3 %s does not judge a command, so it throws and the id is kept',
    async (_name, answer) => {
      const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(answer()));
      const api = httpShippingApi(fetchImpl);

      await expect(
        api.createDispatch(newDispatch('0199b2a0-7c31-7abc-8def-000000000093')),
      ).rejects.toBeInstanceOf(CommandNotJudgedError);
      await expect(
        api.gateOut({
          commandId: '0199b2a0-7c31-7abc-8def-000000000094',
          businessDate,
          dispatchId: shippingSampleIds.readyDispatch,
        }),
      ).rejects.toBeInstanceOf(CommandNotJudgedError);
    },
  );

  it('FGD-T10 TC3 a list that fails to load rejects', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 500));

    await expect(httpShippingApi(fetchImpl).dispatches()).rejects.toThrow(
      'The dispatches could not be loaded.',
    );
  });

  it('#2276 TC6 reads the ready dispatches of a stock key from the contract path, and rejects when the read fails', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const dispatches = await memory.readyDispatchesOfStock(shippingSampleIds.stockKey);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { dispatches } }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'AUTH-005', message: 'x' }, 403));
    const api = httpShippingApi(fetchImpl);

    const found = await api.readyDispatchesOfStock(shippingSampleIds.stockKey);

    expect(found).toEqual([{ dispatchId: shippingSampleIds.readyDispatch, number: 'DSP-00001' }]);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${dispatchPaths.byStockKey}?stockKeyId=${shippingSampleIds.stockKey}`,
    );
    await expect(api.readyDispatchesOfStock(shippingSampleIds.stockKey)).rejects.toThrow(
      'The dispatches of this stock could not be loaded.',
    );
  });

  it('#980 TC1 posts a cancel to its path and keeps the code of a refusal', async () => {
    const commandId = '0199b2a0-7c31-7abc-8def-000000000097';
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: { commandId, dispatchId: shippingSampleIds.readyDispatch, version: 2 },
      }),
    );
    fetchImpl.mockResolvedValueOnce(reply(dispatchErrors.dispatchAlreadyShipped, 422));
    const api = httpShippingApi(fetchImpl);
    const command = {
      commandId,
      businessDate,
      dispatchId: shippingSampleIds.readyDispatch,
      expectedVersion: 1,
      reason: 'Wrong customer',
    };

    const cancelled = await api.cancelDispatch(command);
    const refused = await api.cancelDispatch({
      ...command,
      commandId: '0199b2a0-7c31-7abc-8def-000000000098',
    });

    expect(cancelled.ok && cancelled.result.version).toBe(2);
    expect(refused.ok === false && refused.failure.code).toBe(
      dispatchErrors.dispatchAlreadyShipped.code,
    );
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      dispatchPaths.cancel,
      dispatchPaths.cancel,
    ]);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
  });
});
