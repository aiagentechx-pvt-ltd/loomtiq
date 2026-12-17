import { z } from 'zod';
import { commandId } from './inventory-commands';

/** The device a person uses in the field app, registered for push notifications. */
export const pushDevicePaths = {
  register: '/v1/access/push-devices',
  unregister: '/v1/access/push-devices/unregister',
} as const;

export const pushDeviceLimits = { tokenMax: 4096, appVersionMax: 64 } as const;

export const pushPlatforms = ['android'] as const;
export type PushPlatform = (typeof pushPlatforms)[number];

const deviceInstallId = z.uuid('The device install id must be a UUID.');

/** The person is never in the body: the server takes it from the session. */
export const registerPushDeviceCommand = z.object({
  commandId,
  /** Made once per install of the app and kept until it is uninstalled. */
  deviceInstallId,
  platform: z.enum(pushPlatforms),
  token: z
    .string()
    .min(1, 'The push token is required.')
    .max(
      pushDeviceLimits.tokenMax,
      `The push token is at most ${pushDeviceLimits.tokenMax} characters.`,
    ),
  appVersion: z
    .string()
    .trim()
    .min(1, 'The app version is required.')
    .max(
      pushDeviceLimits.appVersionMax,
      `The app version is at most ${pushDeviceLimits.appVersionMax} characters.`,
    ),
});
export type RegisterPushDeviceCommand = z.infer<typeof registerPushDeviceCommand>;

export const unregisterPushDeviceCommand = z.object({ commandId, deviceInstallId });
export type UnregisterPushDeviceCommand = z.infer<typeof unregisterPushDeviceCommand>;

export const registerPushDeviceResultSchema = z.object({ commandId, deviceInstallId });
export type RegisterPushDeviceResult = z.infer<typeof registerPushDeviceResultSchema>;

/** `removed` is false when the device had no token on file: signing out twice is not an error. */
export const unregisterPushDeviceResultSchema = z.object({
  commandId,
  deviceInstallId,
  removed: z.boolean(),
});
export type UnregisterPushDeviceResult = z.infer<typeof unregisterPushDeviceResultSchema>;
