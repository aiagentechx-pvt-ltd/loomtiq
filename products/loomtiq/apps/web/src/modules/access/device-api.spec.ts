import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpDeviceApi } from '@loomtiq/access/ui';

const DEVICE = {
  id: '0191a0a0-0000-7000-8000-0000000000d1',
  branchId: '0191a0a0-0000-7000-8000-000000000001',
  locationLabel: 'Gate 1',
  state: 'active',
  enrolledAt: '2026-11-02T04:30:00.000Z',
  revokedAt: null,
  lastSeenAt: null,
  version: 1,
};
const COMMAND_ID = '0191a0a0-0000-7000-8000-00000000c001';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch(answer: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(answer);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('#661 device client', () => {
  it('#661 TC1 reads an enrolment answer that carries the code', async () => {
    stubFetch(json(201, { ['data']: { ...DEVICE, deviceCredential: 'K7QM-4XRT' } }));
    const result = await createHttpDeviceApi().enrolDevice({
      commandId: COMMAND_ID,
      branchId: DEVICE.branchId,
      locationLabel: 'Gate 1',
    });
    expect(result).toEqual({ ok: true, ['data']: { ...DEVICE, deviceCredential: 'K7QM-4XRT' } });
  });

  it('#661 TC1 reads a repeated enrolment, which answers with the device and a null code', async () => {
    stubFetch(json(200, { ['data']: { ...DEVICE, deviceCredential: null } }));
    const result = await createHttpDeviceApi().enrolDevice({
      commandId: COMMAND_ID,
      branchId: DEVICE.branchId,
      locationLabel: null,
    });
    expect(result).toEqual({ ok: true, ['data']: { ...DEVICE, deviceCredential: null } });
  });

  it('#661 TC1 refuses an enrolment answer whose code is an empty string', async () => {
    stubFetch(json(201, { ['data']: { ...DEVICE, deviceCredential: '' } }));
    const result = await createHttpDeviceApi().enrolDevice({
      commandId: COMMAND_ID,
      branchId: DEVICE.branchId,
      locationLabel: null,
    });
    expect(result).toMatchObject({ ok: false, failure: { code: 'WRITE-001' } });
  });

  it('#661 TC2 hands on a stale-version refusal with the conflict body', async () => {
    const conflict = {
      version: 2,
      changedBy: { type: 'user', displayName: 'Asha Rao' },
      changedAt: '2026-12-18T08:55:00.000Z',
      server: { ...DEVICE, version: 2 },
    };
    stubFetch(json(409, { code: 'WRITE-003', message: 'Changed by someone else.', conflict }));
    const result = await createHttpDeviceApi().revokeDevice(DEVICE.id, {
      commandId: COMMAND_ID,
      version: 1,
    });
    expect(result).toMatchObject({ ok: false, failure: { code: 'WRITE-003', conflict } });
  });

  it('#661 TC4 hands on the fields of a refusal', async () => {
    const fields = [{ field: 'locationLabel', message: 'Too long.' }];
    stubFetch(json(400, { code: 'WRITE-001', message: 'The request is not valid.', fields }));
    const result = await createHttpDeviceApi().enrolDevice({
      commandId: COMMAND_ID,
      branchId: DEVICE.branchId,
      locationLabel: null,
    });
    expect(result).toMatchObject({ ok: false, failure: { code: 'WRITE-001', fields } });
  });

  it('#661 TC7 keeps whether a branch is active when it reads the branch labels', async () => {
    const branches = [
      {
        id: 'b1',
        code: 'B1',
        name: 'North site',
        companyId: 'c1',
        companyName: 'Co',
        active: true,
      },
      { id: 'b2', code: 'B2', name: 'Old site', companyId: 'c1', companyName: 'Co', active: false },
      { id: 'b3', code: 'B3', name: 'Plain site', companyId: 'c1', companyName: 'Co' },
    ];
    const fetchMock = stubFetch(json(200, { ['data']: { branches } }));
    const result = await createHttpDeviceApi().listPlaces();
    expect(result).toEqual({ ok: true, ['data']: branches });
    expect(fetchMock).toHaveBeenCalledWith('/master-data/organisation/branch-labels', {
      credentials: 'same-origin',
    });
  });

  it('#661 TC7 refuses branch labels that do not match the contract', async () => {
    stubFetch(json(200, { ['data']: { branches: [{ id: 'b1', active: 'yes' }] } }));
    expect((await createHttpDeviceApi().listPlaces()).ok).toBe(false);
  });

  it('#661 TC10 asks for every device, revoked ones included, and refuses a list that is not devices', async () => {
    const fetchMock = stubFetch(json(200, { ['data']: [{ id: 'not-a-device' }] }));
    const result = await createHttpDeviceApi().listDevices();
    expect(result).toMatchObject({ ok: false, failure: { code: 'WRITE-001' } });
    expect(fetchMock).toHaveBeenCalledWith('/access/devices?state=all', {
      credentials: 'same-origin',
    });
  });

  it('#661 TC10 answers a body that is not JSON as an invalid request', async () => {
    stubFetch(new Response('<html>', { status: 502 }));
    expect(await createHttpDeviceApi().listDevices()).toMatchObject({
      ok: false,
      failure: { code: 'WRITE-001' },
    });
  });
});
