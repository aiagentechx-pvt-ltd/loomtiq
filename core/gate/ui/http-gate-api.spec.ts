import { ZodError } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import {
  dockSlotErrors,
  gateCommandErrors,
  gateReadPaths,
  gateStopErrors,
  gateStopReadPaths,
  holdVehicleSchema,
  recordGateInSchema,
} from '@loomtiq/contracts';
import { CommandNotJudgedError, WriteErrorCode } from '@loomtiq/write/envelope';
import {
  createDockSlotSamples,
  createGateSample,
  createHeldStopSample,
  gateSampleDoors,
  gateSampleIds,
  gateSampleStopReasons,
} from './gate-sample';
import { gateSamplePasses } from './memory-pass-register';
import { httpGateApi } from './http-gate-api';
import { MemoryGateApi } from './memory-gate-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000080';
const businessDate = '2026-12-01';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http gate api', () => {
  it('PICK-08 TC9 sends pageSize and pageToken and parses nextPageToken', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { rows: [], nextPageToken: 'after-this', total: 0 } }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { rows: [], nextPageToken: null, total: 0 } }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { rows: [], nextPageToken: null, total: 0 } }),
    );
    const api = httpGateApi(fetchImpl);

    const first = await api.onSite({ pageSize: 25 });
    const second = await api.onSite({ pageSize: 25, pageToken: first.nextPageToken ?? undefined });
    await api.onSite();

    expect(first.nextPageToken).toBe('after-this');
    expect(second.nextPageToken).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${gateReadPaths.onSite}?pageSize=25`);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `${gateReadPaths.onSite}?pageSize=25&pageToken=after-this`,
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(gateReadPaths.onSite);
  });

  it('#745 TC5 the client throws when the page has no total', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [], nextPageToken: null } }));

    await expect(httpGateApi(fetchImpl).onSite()).rejects.toBeInstanceOf(ZodError);
  });

  it('reads on-site visits and one visit from the contract paths', async () => {
    const sample = createGateSample();
    const memory = new MemoryGateApi({ withSampleVisit: true });
    const onSite = await memory.onSite();
    const visit = await memory.visit(sample.visit.id);

    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: onSite }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: visit }));

    const api = httpGateApi(fetchImpl);
    expect((await api.onSite()).rows).toHaveLength(1);
    expect((await api.visit(sample.visit.id))?.vehicleRef).toBe('TRK-4471');
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(gateReadPaths.onSite);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      gateReadPaths.visit.replace('{gateVisitId}', sample.visit.id),
    );
  });

  it('posts gate-in and gate-out, and maps a refusal', async () => {
    const sample = createGateSample();
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: null,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply(
        {
          code: gateCommandErrors.expectedReceiptOnSite.code,
          message: gateCommandErrors.expectedReceiptOnSite.message,
        },
        422,
      ),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId: '0199b2a0-7c31-7abc-8def-000000000081',
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: '2026-12-01T09:00:00.000Z',
        },
      }),
    );

    const api = httpGateApi(fetchImpl);
    const gated = await api.recordGateIn(
      recordGateInSchema.parse({
        commandId,
        businessDate,
        vehicleRef: 'TRK-1',
        driverName: 'Driver',
        expectedReceiptIds: [sample.choice.expectedReceiptId],
      }),
    );
    expect(gated.ok).toBe(true);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/visits');

    const refused = await api.recordGateIn(
      recordGateInSchema.parse({
        commandId: '0199b2a0-7c31-7abc-8def-000000000082',
        businessDate,
        vehicleRef: 'TRK-2',
        driverName: 'Driver',
        expectedReceiptIds: [sample.choice.expectedReceiptId],
      }),
    );
    expect(refused).toEqual({
      ok: false,
      failure: {
        code: gateCommandErrors.expectedReceiptOnSite.code,
        message: gateCommandErrors.expectedReceiptOnSite.message,
      },
    });

    const out = await api.recordGateOut({
      commandId: '0199b2a0-7c31-7abc-8def-000000000081',
      businessDate,
      gateVisitId: gateSampleIds.visit,
    });
    expect(out.ok).toBe(true);
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(`/v1/gate/visits/${gateSampleIds.visit}/gate-out`);
  });

  it('#727 TC9 sends the details in the gate-in body and parses them on the visit', async () => {
    const sample = createGateSample();
    const command = recordGateInSchema.parse({
      commandId,
      businessDate,
      vehicleRef: 'TRK-3',
      driverName: 'Driver',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
      details: {
        sealRef: 'SL-220931',
        grossWeight: { value: '14820', unit: 'KGM' },
        invoiceGrossWeight: { value: '14760', unit: 'KGM' },
      },
    });
    // The server stores a weight as numeric(20, 6) and reads it back with six decimals.
    const stored = {
      ...sample.visit,
      details: {
        sealRef: 'SL-220931',
        grossWeight: { value: '14820.000000', unit: 'KGM' },
        invoiceGrossWeight: { value: '14760.000000', unit: 'KGM' },
      },
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: null,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: stored }));

    const api = httpGateApi(fetchImpl);
    await api.recordGateIn(command);
    const visit = await api.visit(gateSampleIds.visit);

    const body: unknown = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      details: { sealRef: 'SL-220931', grossWeight: { value: '14820', unit: 'KGM' } },
    });
    expect(visit?.details).toMatchObject({
      sealRef: 'SL-220931',
      invoiceGrossWeight: { value: '14760.000000', unit: 'KGM' },
    });
  });

  it('#728 TC6 sends the checks and photo ids in the gate-in body and parses them on the visit', async () => {
    const sample = createGateSample();
    const checks = [
      { key: 'seal_intact', passed: true },
      { key: 'driver_ready', passed: false },
    ];
    const photoFileIds = [gateSampleIds.guard];
    const command = recordGateInSchema.parse({
      commandId,
      businessDate,
      vehicleRef: 'TRK-3',
      driverName: 'Driver',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
      details: { checks, photoFileIds },
    });
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: null,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { ...sample.visit, details: { checks, photoFileIds } } }),
    );

    const api = httpGateApi(fetchImpl);
    await api.recordGateIn(command);
    const visit = await api.visit(gateSampleIds.visit);

    const body: unknown = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({ details: { checks, photoFileIds } });
    expect(visit?.details).toMatchObject({ checks, photoFileIds });
  });

  const hold = holdVehicleSchema.parse({
    commandId,
    businessDate,
    vehicleRef: 'TRK-5120',
    driverName: 'Imran S',
    expectedReceiptIds: [],
    reasonCode: 'papers_missing',
  });
  const heldResult = {
    commandId,
    gateStopId: gateSampleIds.stop,
    status: 'held',
    stoppedAt: '2026-12-01T07:18:00.000Z',
    decidedAt: null,
  };

  it('#2010 TC1 asks for the held vehicles and gives the parsed page', async () => {
    const page = { rows: [createHeldStopSample()], nextPageToken: null, total: 1 };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ ['data']: page }));

    const stops = await httpGateApi(fetchImpl).stops({ status: 'held' });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/stops?status=held');
    expect(stops).toEqual(page);
  });

  it('#2010 TC1 reads one stop and the reasons, and gives null for a stop that is not found', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: createHeldStopSample() }))
      .mockResolvedValueOnce(reply({}, 404))
      .mockResolvedValueOnce(reply({ ['data']: gateSampleStopReasons }));
    const api = httpGateApi(fetchImpl);

    expect(await api.stop(gateSampleIds.stop)).toEqual(createHeldStopSample());
    expect(await api.stop(gateSampleIds.stop)).toBeNull();
    expect(await api.stopReasons()).toEqual(gateSampleStopReasons);
    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      `/v1/gate/stops/${gateSampleIds.stop}`,
      `/v1/gate/stops/${gateSampleIds.stop}`,
      gateStopReadPaths.reasons,
    ]);
  });

  it('#2010 TC2 posts a hold and gives the stop, or the refusal with its code', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: heldResult }))
      .mockResolvedValueOnce(reply(gateStopErrors.expectedReceiptHeld, 422));
    const api = httpGateApi(fetchImpl);

    expect(await api.holdVehicle(hold)).toEqual({ ok: true, stop: heldResult });
    expect(await api.holdVehicle(hold)).toEqual({
      ok: false,
      failure: gateStopErrors.expectedReceiptHeld,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/stops');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(hold);
  });

  it('#2010 TC2 posts each way of turning a vehicle away to its own path', async () => {
    const turnedAway = {
      ...heldResult,
      status: 'turned_away',
      decidedAt: '2026-12-01T07:30:00.000Z',
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(reply({ ['data']: turnedAway })));
    const api = httpGateApi(fetchImpl);

    await api.turnVehicleAway(hold);
    await api.turnHeldVehicleAway({
      commandId,
      businessDate,
      gateStopId: gateSampleIds.stop,
      reasonCode: 'papers_missing',
    });

    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      '/v1/gate/stops/turn-away',
      `/v1/gate/stops/${gateSampleIds.stop}/turn-away`,
    ]);
  });

  it('#2010 TC3 throws when the server did not judge a hold, so it can be sent again', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply({}, 503));
    const api = httpGateApi(fetchImpl);

    await expect(api.holdVehicle(hold)).rejects.toThrow('Failed to fetch');
    await expect(api.holdVehicle(hold)).rejects.toBeInstanceOf(CommandNotJudgedError);
  });

  const doorSave = {
    commandId,
    businessDate,
    dockDoorId: gateSampleIds.dockDoor,
    expectedVersion: 1,
    code: 'DOCK-1',
    name: 'Dock 1',
    status: 'active' as const,
  };
  const doorAssign = {
    commandId,
    businessDate,
    gateVisitId: gateSampleIds.visit,
    dockDoorId: gateSampleIds.dockDoor,
  };

  it('#2023 TC1 asks for the active dock doors and gives the parsed list', async () => {
    const doors = {
      rows: gateSampleDoors.map((door) => ({ ...door, vehicleOnDoor: null })),
      total: 3,
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ ['data']: doors }));

    expect(await httpGateApi(fetchImpl).dockDoors({ status: 'active' })).toEqual(doors);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/dock-doors?status=active');
  });

  it('#2023 TC2 posts a door, and gives the saved version or the version conflict', async () => {
    const saved = { commandId, dockDoorId: gateSampleIds.dockDoor, status: 'active', version: 2 };
    const conflict = { code: WriteErrorCode.conflict, message: 'Someone changed it.' };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: saved }))
      .mockResolvedValueOnce(reply(conflict, 409));
    const api = httpGateApi(fetchImpl);

    expect(await api.saveDockDoor(doorSave)).toEqual({ ok: true, door: saved });
    expect(await api.saveDockDoor(doorSave)).toEqual({ ok: false, failure: conflict });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/dock-doors');
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(doorSave);
  });

  it('#2023 TC3 posts the door of a vehicle to its visit', async () => {
    const assigned = {
      commandId,
      gateVisitId: gateSampleIds.visit,
      dockDoor: {
        id: gateSampleIds.dockDoor,
        code: 'DOCK-1',
        name: 'Dock 1',
        assignedAt: '2026-12-01T07:30:00.000Z',
      },
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ ['data']: assigned }));

    expect(await httpGateApi(fetchImpl).assignDockDoor(doorAssign)).toEqual({ ok: true, assigned });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/gate/visits/${gateSampleIds.visit}/dock-door`);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(doorAssign);
  });

  it('#2023 TC4 throws when the server did not judge an assign, so it can be sent again', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply({}, 503));
    const api = httpGateApi(fetchImpl);

    await expect(api.assignDockDoor(doorAssign)).rejects.toThrow('Failed to fetch');
    await expect(api.assignDockDoor(doorAssign)).rejects.toBeInstanceOf(CommandNotJudgedError);
  });

  const slotBooking = {
    commandId,
    businessDate,
    dockDoorId: gateSampleIds.dockDoorOther,
    slotDate: businessDate,
    startTime: '09:00',
    endTime: '10:00',
    expectedReceiptIds: [gateSampleIds.expectedReceipt],
  };
  const slotAt = { dockSlotId: gateSampleIds.bookedSlot, expectedVersion: 1 };
  const slotResult = {
    commandId,
    dockSlotId: gateSampleIds.bookedSlot,
    status: 'booked',
    version: 1,
  };

  it('#2034 TC1 asks for the dock schedule of a date and gives the parsed one', async () => {
    const schedule = { slotDate: businessDate, asOf: null, doors: [] };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ ['data']: schedule }));

    expect(await httpGateApi(fetchImpl).dockSchedule({ slotDate: businessDate })).toEqual(schedule);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/gate/dock-schedule?slotDate=${businessDate}`);
  });

  it('#2034 reads one slot, and null when the branch has none with that id', async () => {
    const [slot] = createDockSlotSamples();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: slot }))
      .mockResolvedValueOnce(reply({}, 404));
    const api = httpGateApi(fetchImpl);

    expect(await api.dockSlot(gateSampleIds.bookedSlot)).toEqual(slot);
    expect(await api.dockSlot(gateSampleIds.bookedSlot)).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/gate/dock-slots/${gateSampleIds.bookedSlot}`);
  });

  it('#2034 TC2 posts a booking, and gives the result or the refusal', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: slotResult }))
      .mockResolvedValueOnce(reply(dockSlotErrors.dockSlotOverlap, 422));
    const api = httpGateApi(fetchImpl);

    expect(await api.bookDockSlot(slotBooking)).toEqual({ ok: true, slot: slotResult });
    expect(await api.bookDockSlot(slotBooking)).toEqual({
      ok: false,
      failure: dockSlotErrors.dockSlotOverlap,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/dock-slots');
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(slotBooking);
  });

  it('#2034 posts a change and a cancel to the slot', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => reply({ ['data']: slotResult }));
    const api = httpGateApi(fetchImpl);
    await api.changeDockSlot({ ...slotBooking, ...slotAt });
    await api.cancelDockSlot({ commandId, businessDate, ...slotAt });

    const path = `/v1/gate/dock-slots/${gateSampleIds.bookedSlot}`;
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([`${path}/change`, `${path}/cancel`]);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toMatchObject(slotAt);
  });

  it('#2034 TC3 throws when the server did not judge a booking, so it can be sent again', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply({}, 503));
    const api = httpGateApi(fetchImpl);

    await expect(api.bookDockSlot(slotBooking)).rejects.toThrow('Failed to fetch');
    await expect(api.bookDockSlot(slotBooking)).rejects.toBeInstanceOf(CommandNotJudgedError);
  });

  it('#1812 reads the pass register with the tab and the search', async () => {
    const register = { rows: [...gateSamplePasses], nextPageToken: null };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: register }))
      .mockResolvedValueOnce(reply({}, 503));
    const api = httpGateApi(fetchImpl);

    expect(await api.passRegister({ direction: 'inbound', search: 'ER 1' })).toEqual(register);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      '/v1/gate/pass-register?direction=inbound&search=ER+1',
    );
    await expect(api.passRegister()).rejects.toThrow('The gate passes could not be loaded.');
  });
});
