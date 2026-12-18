import {
  deviceDataSchema,
  enrolDeviceSchema,
  enrolledDeviceSchema,
  issueBadgeSchema,
  issuedPinSchema,
  issuePinSchema,
  personFloorStateSchema,
  revokeBadgeSchema,
  revokeDeviceSchema,
} from '../src/floor-admin';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const branchId = '0199b2a0-7c31-7abc-8def-000000000002';
const userId = '0199b2a0-7c31-7abc-8def-000000000003';
const versionFourId = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f';

const enrolBody = { commandId, branchId, locationLabel: 'Cutting floor' };
const device = {
  id: userId,
  branchId,
  locationLabel: null,
  state: 'active',
  enrolledAt: '2026-12-17T04:30:00.000Z',
  revokedAt: null,
  lastSeenAt: null,
  version: 1,
};

describe('floor admin contract', () => {
  it('CON-01 TC1 enrolment parses a valid body and refuses a missing command id or a long label', () => {
    expect(enrolDeviceSchema.safeParse(enrolBody).success).toBe(true);
    expect(enrolDeviceSchema.safeParse({ ...enrolBody, locationLabel: null }).success).toBe(true);
    expect(enrolDeviceSchema.safeParse({ branchId, locationLabel: null }).success).toBe(false);
    expect(
      enrolDeviceSchema.safeParse({ ...enrolBody, locationLabel: 'x'.repeat(61) }).success,
    ).toBe(false);
  });

  it('CON-01 TC2 enrolment refuses a command id that is not a version 7 UUID', () => {
    expect(enrolDeviceSchema.safeParse({ ...enrolBody, commandId: versionFourId }).success).toBe(
      false,
    );
  });

  it('CON-01 TC3 every body refuses an unknown field', () => {
    const extra = { surprise: true };
    const identityCheck = { method: 'Photo id' };
    expect(enrolDeviceSchema.safeParse({ ...enrolBody, ...extra }).success).toBe(false);
    expect(revokeDeviceSchema.safeParse({ commandId, version: 1, ...extra }).success).toBe(false);
    expect(issueBadgeSchema.safeParse({ commandId, userId, ...extra }).success).toBe(false);
    expect(revokeBadgeSchema.safeParse({ commandId, userId, ...extra }).success).toBe(false);
    expect(issuePinSchema.safeParse({ commandId, userId, identityCheck, ...extra }).success).toBe(
      false,
    );
    expect(
      issuePinSchema.safeParse({ commandId, userId, identityCheck: { ...identityCheck, ...extra } })
        .success,
    ).toBe(false);
  });

  it('CON-01 TC3 the bodies parse when they are valid', () => {
    expect(revokeDeviceSchema.safeParse({ commandId, version: 1 }).success).toBe(true);
    expect(revokeDeviceSchema.safeParse({ commandId, version: 0 }).success).toBe(false);
    expect(issueBadgeSchema.safeParse({ commandId, userId }).success).toBe(true);
    expect(revokeBadgeSchema.safeParse({ commandId, userId }).success).toBe(true);
    expect(
      issuePinSchema.safeParse({ commandId, userId, identityCheck: { method: 'Photo id' } })
        .success,
    ).toBe(true);
    expect(
      issuePinSchema.safeParse({ commandId, userId, identityCheck: { method: '  ' } }).success,
    ).toBe(false);
  });

  it('CON-01 TC4 an issued PIN of three or seven digits is refused', () => {
    const expiresAt = '2026-12-17T05:00:00.000Z';
    expect(issuedPinSchema.safeParse({ temporaryPin: '1234', expiresAt }).success).toBe(true);
    expect(issuedPinSchema.safeParse({ temporaryPin: '123456', expiresAt }).success).toBe(true);
    expect(issuedPinSchema.safeParse({ temporaryPin: '123', expiresAt }).success).toBe(false);
    expect(issuedPinSchema.safeParse({ temporaryPin: '1234567', expiresAt }).success).toBe(false);
  });

  it('CON-01 TC5 only the enrolment answer carries the device credential', () => {
    expect(enrolledDeviceSchema.safeParse({ ...device, deviceCredential: 'secret' }).success).toBe(
      true,
    );
    expect(enrolledDeviceSchema.safeParse(device).success).toBe(false);
    expect(
      deviceDataSchema.safeParse({ ...device, deviceCredential: 'secret' }).data,
    ).not.toHaveProperty('deviceCredential');
  });

  it('ACC-U02 contract: a person floor state carries the live badge or null and the PIN state, never a credential', () => {
    const badge = { userId, issuedAt: '2026-12-18T09:00:00.000Z', expiresAt: null };
    expect(personFloorStateSchema.safeParse({ badge, pin: 'must-change' }).success).toBe(true);
    expect(personFloorStateSchema.safeParse({ badge: null, pin: 'none' }).success).toBe(true);
    expect(personFloorStateSchema.safeParse({ badge: null, pin: 'unknown' }).success).toBe(false);
    expect(
      personFloorStateSchema.safeParse({ badge: { ...badge, qrPayload: 'lq1.x' }, pin: 'set' }).data
        ?.badge,
    ).not.toHaveProperty('qrPayload');
  });
});
