import { z } from 'zod';
import { commandId } from './inventory-commands';

export const deviceLocationLimit = 60;
export const deviceStateSchema = z.enum(['active', 'revoked']);

export type DeviceState = z.infer<typeof deviceStateSchema>;

/** `POST /access/devices`. */
export const enrolDeviceSchema = z
  .object({
    commandId,
    branchId: z.uuid(),
    locationLabel: z.string().trim().max(deviceLocationLimit).nullable(),
  })
  .strict();

export type EnrolDeviceInput = z.infer<typeof enrolDeviceSchema>;

export const deviceDataSchema = z.object({
  id: z.uuid(),
  branchId: z.uuid(),
  locationLabel: z.string().nullable(),
  state: deviceStateSchema,
  enrolledAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  lastSeenAt: z.iso.datetime().nullable(),
  version: z.number().int().min(1),
});

export type DeviceData = z.infer<typeof deviceDataSchema>;

/** The answer to enrolment only: the credential is shown once and never stored in a readable form. */
export const enrolledDeviceSchema = deviceDataSchema.extend({
  deviceCredential: z.string().min(1),
});

export type EnrolledDevice = z.infer<typeof enrolledDeviceSchema>;

/** `POST /access/devices/:id/revoke`. */
export const revokeDeviceSchema = z
  .object({ commandId, version: z.number().int().min(1) })
  .strict();

export type RevokeDeviceInput = z.infer<typeof revokeDeviceSchema>;

/** `GET /access/devices?state=`. Leave `state` out for the devices that are active. */
export const deviceQuerySchema = z.object({
  state: z.enum(['active', 'revoked', 'all']).default('active'),
});

export type DeviceQuery = z.infer<typeof deviceQuerySchema>;

export const deviceListSchema = z.array(deviceDataSchema);

/** `POST /access/badges`: issues, or replaces, the badge of one person. */
export const issueBadgeSchema = z.object({ commandId, userId: z.uuid() }).strict();

export type IssueBadgeInput = z.infer<typeof issueBadgeSchema>;

export const badgeDataSchema = z.object({
  userId: z.uuid(),
  issuedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
});

export type BadgeData = z.infer<typeof badgeDataSchema>;

/** The QR payload is shown once. */
export const issuedBadgeSchema = badgeDataSchema.extend({ qrPayload: z.string().min(1) });

export type IssuedBadge = z.infer<typeof issuedBadgeSchema>;

/** `POST /access/badges/revoke`. */
export const revokeBadgeSchema = z.object({ commandId, userId: z.uuid() }).strict();

export type RevokeBadgeInput = z.infer<typeof revokeBadgeSchema>;

/** `POST /access/pins/issue`: a temporary PIN, shown once. The desk records its identity check, as for a temporary password. */
export const issuePinSchema = z
  .object({
    commandId,
    userId: z.uuid(),
    identityCheck: z.object({ method: z.string().trim().min(1).max(100) }).strict(),
  })
  .strict();

export type IssuePinInput = z.infer<typeof issuePinSchema>;

export const issuedPinSchema = z.object({
  temporaryPin: z.string().regex(/^\d{4,6}$/),
  expiresAt: z.iso.datetime(),
});

export type IssuedPin = z.infer<typeof issuedPinSchema>;

/** Where a person's floor PIN stands: none issued, a temporary one to change at the next floor sign-in, or their own. */
export const pinStateSchema = z.enum(['none', 'must-change', 'set']);

export type PinState = z.infer<typeof pinStateSchema>;

/** `GET /access/people/:userId/floor`: the person's live badge (null when they hold none) and PIN state, never a credential. */
export const personFloorStateSchema = z.object({
  badge: badgeDataSchema.nullable(),
  pin: pinStateSchema,
});

export type PersonFloorState = z.infer<typeof personFloorStateSchema>;
