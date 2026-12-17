import {
  pushDeviceLimits,
  registerPushDeviceCommand,
  registerPushDeviceResultSchema,
  unregisterPushDeviceCommand,
  unregisterPushDeviceResultSchema,
} from '../src';

const registration = {
  commandId: '0198f8a0-7b1c-7d3e-8f4a-5b6c7d8e9f01',
  deviceInstallId: '4f8b1c52-3a6d-4e7f-9a10-2b3c4d5e6f70',
  platform: 'android',
  token: 'fcm-token-value',
  appVersion: '1.4.0',
};

describe('push device contract', () => {
  it('PUSH-T01 TC1 parses a valid registration', () => {
    expect(registerPushDeviceCommand.parse(registration)).toEqual(registration);
  });

  it('PUSH-T01 TC1 refuses an empty token and a token over the limit', () => {
    expect(registerPushDeviceCommand.safeParse({ ...registration, token: '' }).success).toBe(false);
    const longest = 'a'.repeat(pushDeviceLimits.tokenMax);
    expect(registerPushDeviceCommand.safeParse({ ...registration, token: longest }).success).toBe(
      true,
    );
    expect(
      registerPushDeviceCommand.safeParse({ ...registration, token: `${longest}a` }).success,
    ).toBe(false);
  });

  it('PUSH-T01 TC1 refuses an install id that is not a UUID, in both commands', () => {
    expect(
      registerPushDeviceCommand.safeParse({ ...registration, deviceInstallId: 'device-1' }).success,
    ).toBe(false);
    expect(
      unregisterPushDeviceCommand.safeParse({
        commandId: registration.commandId,
        deviceInstallId: 'device-1',
      }).success,
    ).toBe(false);
  });

  it('PUSH-T01 TC1 refuses a platform other than android, a missing app version and a command id that is not a UUIDv7', () => {
    expect(registerPushDeviceCommand.safeParse({ ...registration, platform: 'ios' }).success).toBe(
      false,
    );
    expect(registerPushDeviceCommand.safeParse({ ...registration, appVersion: ' ' }).success).toBe(
      false,
    );
    expect(
      registerPushDeviceCommand.safeParse({
        ...registration,
        commandId: registration.deviceInstallId,
      }).success,
    ).toBe(false);
  });

  it('PUSH-T01 TC5 leaves a person out of the registration: a userId in the body is dropped', () => {
    const parsed = registerPushDeviceCommand.parse({ ...registration, userId: 'someone-else' });
    expect(parsed).not.toHaveProperty('userId');
  });

  it('PUSH-T01 TC2 reads back the results the receipt stores', () => {
    const ids = {
      commandId: registration.commandId,
      deviceInstallId: registration.deviceInstallId,
    };
    expect(registerPushDeviceResultSchema.parse(ids)).toEqual(ids);
    expect(unregisterPushDeviceResultSchema.parse({ ...ids, removed: false })).toEqual({
      ...ids,
      removed: false,
    });
  });
});
