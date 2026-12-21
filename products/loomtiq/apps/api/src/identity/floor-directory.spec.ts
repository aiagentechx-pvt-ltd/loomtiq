import { ServiceUnavailableException } from '@nestjs/common';
import {
  BadgeError,
  FloorDeviceError,
  HashPoolBusyError,
  PinError,
  type FloorDevice,
} from '@loomtiq/iam';
import { IdentityDirectoryError } from '@loomtiq/access';
import { createFloorDirectory, type FloorOperations } from './floor-directory';

const ORGANISATION = '0198a000-0000-7000-8000-000000000001';
const PERSON = '0198a000-0000-7000-8000-000000000002';
const DEVICE_ID = '0198a000-0000-7000-8000-000000000003';
const BRANCH = '0198a000-0000-7000-8000-000000000004';
const ENROLLED_AT = new Date('2026-12-01T08:00:00.000Z');
const REVOKED_AT = new Date('2026-12-02T08:00:00.000Z');

function device(overrides: Partial<FloorDevice> = {}): FloorDevice {
  return {
    id: DEVICE_ID,
    organizationId: ORGANISATION,
    branchId: BRANCH,
    locationLabel: 'Cutting 1',
    enrolledAt: ENROLLED_AT,
    enrolledBy: 'ADM-1',
    revokedAt: null,
    revokedBy: null,
    lastSeenAt: null,
    version: 1,
    ...overrides,
  };
}

function refused(): Promise<never> {
  return Promise.reject(new Error('not used'));
}

function operations(overrides: Partial<FloorOperations>): FloorOperations {
  return {
    enrolDevice: refused,
    listDevices: refused,
    readDevice: refused,
    revokeDevice: refused,
    readBadge: refused,
    issueBadge: refused,
    revokeBadge: refused,
    issuePin: refused,
    readPinState: refused,
    endSessions: refused,
    ...overrides,
  };
}

const revokeInput = {
  organizationId: ORGANISATION,
  id: DEVICE_ID,
  expectedVersion: 1,
  revokedBy: 'ADM-1',
};
const pinInput = { organizationId: ORGANISATION, userId: PERSON, issuedBy: 'ADM-1' };

describe('API-A01 floor directory over IAM', () => {
  it('API-A01 TC2 an IAM refusal of an unknown organisation, person or badge holder is a directory error', async () => {
    const floor = createFloorDirectory(
      operations({
        enrolDevice: () =>
          Promise.reject(new FloorDeviceError('organisation-missing', 'No organisation.')),
        issueBadge: () => Promise.reject(new BadgeError('person-missing', 'No person.')),
        issuePin: () => Promise.reject(new PinError('person-missing', 'No person.')),
      }),
    );
    await expect(
      floor.enrolDevice({
        organizationId: ORGANISATION,
        branchId: BRANCH,
        locationLabel: null,
        enrolledBy: 'ADM-1',
      }),
    ).rejects.toMatchObject({ name: 'IdentityDirectoryError', field: 'organizationId' });
    await expect(
      floor.issueBadge({ organizationId: ORGANISATION, userId: PERSON, issuedBy: 'ADM-1' }),
    ).rejects.toBeInstanceOf(IdentityDirectoryError);
    await expect(floor.issuePin(pinInput)).rejects.toMatchObject({ field: 'user' });
  });

  it('API-A01 TC2 a stale version answers the device as it stands now', async () => {
    const floor = createFloorDirectory(
      operations({
        revokeDevice: () => Promise.resolve('conflict'),
        readDevice: () => Promise.resolve(device({ version: 3 })),
      }),
    );
    await expect(floor.revokeDevice(revokeInput)).resolves.toMatchObject({
      status: 'stale',
      current: { id: DEVICE_ID, version: 3, state: 'active', updatedBy: 'ADM-1' },
    });
  });

  it("API-A01 TC2 a device that is not the organisation's answers not-found", async () => {
    const floor = createFloorDirectory(
      operations({
        revokeDevice: () => Promise.resolve('conflict'),
        readDevice: () => Promise.resolve(null),
      }),
    );
    await expect(floor.revokeDevice(revokeInput)).resolves.toEqual({ status: 'not-found' });
  });

  it('API-A01 TC2 a revoked device carries the time and person of the revoke', async () => {
    const revoked = device({ version: 2, revokedAt: REVOKED_AT, revokedBy: 'ADM-2' });
    const floor = createFloorDirectory(
      operations({ revokeDevice: () => Promise.resolve({ status: 'revoked', device: revoked }) }),
    );
    await expect(floor.revokeDevice(revokeInput)).resolves.toEqual({
      status: 'revoked',
      device: expect.objectContaining({
        state: 'revoked',
        version: 2,
        updatedAt: REVOKED_AT,
        updatedBy: 'ADM-2',
      }),
    });
  });

  it("#657 TC2 a device that another call revoked first answers stale with that call's device", async () => {
    const winner = device({ version: 2, revokedAt: REVOKED_AT, revokedBy: 'ADM-2' });
    const floor = createFloorDirectory(
      operations({
        revokeDevice: () => Promise.resolve({ status: 'already-revoked', device: winner }),
      }),
    );
    await expect(floor.revokeDevice(revokeInput)).resolves.toEqual({
      status: 'stale',
      current: expect.objectContaining({ state: 'revoked', version: 2, updatedBy: 'ADM-2' }),
    });
  });

  it('an enrolled device answers its credential and no credential hash', async () => {
    const floor = createFloorDirectory(
      operations({
        enrolDevice: () => Promise.resolve({ device: device(), credential: 'secret-credential' }),
      }),
    );
    const enrolled = await floor.enrolDevice({
      organizationId: ORGANISATION,
      branchId: BRANCH,
      locationLabel: 'Cutting 1',
      enrolledBy: 'ADM-1',
    });
    expect(enrolled).toMatchObject({
      deviceCredential: 'secret-credential',
      state: 'active',
      updatedAt: ENROLLED_AT,
    });
    expect(enrolled).not.toHaveProperty('credentialHash');
  });

  it('a busy password hasher is a retryable refusal, not a server error', async () => {
    const floor = createFloorDirectory(
      operations({ issuePin: () => Promise.reject(new HashPoolBusyError()) }),
    );
    await expect(floor.issuePin(pinInput)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('a temporary PIN ends the sessions the person has open', async () => {
    const ended: string[] = [];
    const floor = createFloorDirectory(
      operations({
        issuePin: () => Promise.resolve({ temporaryPin: '123456', expiresAt: REVOKED_AT }),
        endSessions: (userId) => {
          ended.push(userId);
          return Promise.resolve();
        },
      }),
    );
    await expect(floor.issuePin(pinInput)).resolves.toEqual({
      temporaryPin: '123456',
      expiresAt: REVOKED_AT,
    });
    expect(ended).toEqual([PERSON, PERSON]);
  });

  it("a refused PIN leaves the person's sessions open", async () => {
    let ended = 0;
    const floor = createFloorDirectory(
      operations({
        issuePin: () => Promise.reject(new PinError('person-missing', 'No person.')),
        endSessions: () => {
          ended += 1;
          return Promise.resolve();
        },
      }),
    );
    await expect(floor.issuePin(pinInput)).rejects.toBeInstanceOf(IdentityDirectoryError);
    expect(ended).toBe(0);
  });

  it('a temporary PIN whose sessions cannot be ended names the person and keeps the cause', async () => {
    const cause = new Error('IAM is down');
    const floor = createFloorDirectory(
      operations({
        issuePin: () => Promise.resolve({ temporaryPin: '123456', expiresAt: REVOKED_AT }),
        endSessions: () => Promise.reject(cause),
      }),
    );
    const failure: unknown = await floor.issuePin(pinInput).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({ cause });
    expect(failure).toHaveProperty('message', expect.stringContaining(PERSON));
    expect(failure).toHaveProperty('message', expect.not.stringContaining('123456'));
  });
});
