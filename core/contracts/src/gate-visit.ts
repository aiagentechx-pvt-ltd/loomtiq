import { z } from 'zod';
import { pageSize, pageToken, quantitySchema } from './inventory-read';
import { count, id, namedRef, person } from './purchasing-refs';

export const gateLimits = {
  vehicleRefLength: 30,
  driverNameLength: 80,
  expectedReceiptsPerVisitMax: 10,
  driverPhoneLength: 30,
  referenceLength: 40,
  photosPerVisitMax: 10,
} as const;

export const gateMessages = {
  receiptRepeated: 'Each expected receipt can be named once per visit.',
  checkRepeated: 'Each security check can be answered once per visit.',
  photoRepeated: 'Each photo can be attached once per visit.',
  noteNeedsStop: 'A note about letting a vehicle in needs the stop it is let in from.',
  textHasNul: 'Text cannot contain a NUL character.',
};

export const gateReadPaths = {
  onSite: '/v1/gate/visits/on-site',
  visit: '/v1/gate/visits/{gateVisitId}',
} as const;

/** Trimmed text of 1 to `max` characters, without the NUL character a database text cannot hold. */
export const shortText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !text.includes('\u0000'), { message: gateMessages.textHasNul });
export const vehicleRef = shortText(gateLimits.vehicleRefLength);
export const driverName = shortText(gateLimits.driverNameLength);

/** What the guard ticks at gate-in. A key is a code; the screen words it. */
export const gateCheckKeys = [
  'seal_intact',
  'documents_present',
  'vehicle_clean',
  'driver_ready',
] as const;
export const gateCheckSchema = z.object({ key: z.enum(gateCheckKeys), passed: z.boolean() });

const optionalText = (max: number) => shortText(max).nullable().default(null);

/** What the guard records beside the vehicle. Visits recorded before this have none (null or absent). */
export const gateVisitDetailsSchema = z.object({
  driverPhone: optionalText(gateLimits.driverPhoneLength),
  containerRef: optionalText(gateLimits.referenceLength),
  sealRef: optionalText(gateLimits.referenceLength),
  invoiceRef: optionalText(gateLimits.referenceLength),
  deliveryNoteRef: optionalText(gateLimits.referenceLength),
  /** The vehicle's gross weight at gate-in, typed by the guard, and the gross weight on the invoice. */
  grossWeight: quantitySchema.nullable().default(null),
  invoiceGrossWeight: quantitySchema.nullable().default(null),
  checks: z
    .array(gateCheckSchema)
    .max(gateCheckKeys.length)
    .refine((checks) => new Set(checks.map((check) => check.key)).size === checks.length, {
      message: gateMessages.checkRepeated,
    })
    .default([]),
  photoFileIds: z
    .array(id)
    .max(gateLimits.photosPerVisitMax)
    .refine((ids) => new Set(ids).size === ids.length, { message: gateMessages.photoRepeated })
    .default([]),
});

/** The stop a visit was let in from. */
export const visitStopSchema = z.object({
  id,
  /** Plain text, because the stop contract imports this file and cannot be imported back. */
  reasonCode: z.string().min(1),
  stoppedAt: z.iso.datetime(),
  /** Whole seconds from the stop to the gate-in. Never part of the waiting time. */
  heldSeconds: count,
});

/** The dock door of a visit, and since when. */
export const visitDockDoorSchema = namedRef.extend({ assignedAt: z.iso.datetime() });

export const gateVisitSchema = z.object({
  id,
  vehicleRef,
  driverName,
  /** UTC instants set by the server (rule 4). */
  gateInAt: z.iso.datetime(),
  /** Null until the vehicle leaves. */
  gateOutAt: z.iso.datetime().nullable(),
  recordedBy: person,
  expectedReceipts: z
    .array(z.object({ id, number: z.string() }))
    .min(1)
    .max(gateLimits.expectedReceiptsPerVisitMax),
  details: gateVisitDetailsSchema.optional(),
  /** Null for a vehicle that was let in at once. */
  stop: visitStopSchema.nullable().default(null),
  /** Null for a vehicle that waits for a door. */
  dockDoor: visitDockDoorSchema.nullable().default(null),
});

export const onSiteVisitsQuerySchema = z.object({ pageSize, pageToken: pageToken.optional() });
export type OnSiteVisitsQuery = z.input<typeof onSiteVisitsQuerySchema>;
export const onSiteVisitsSchema = z.object({
  rows: z.array(gateVisitSchema),
  nextPageToken: z.string().nullable(),
  /** Every vehicle on site, not only this page. */
  total: count,
});

export type GateVisit = z.infer<typeof gateVisitSchema>;
export type GateVisitDetails = z.infer<typeof gateVisitDetailsSchema>;
export type VisitDockDoor = z.infer<typeof visitDockDoorSchema>;
export type GateCheck = z.infer<typeof gateCheckSchema>;
export type OnSiteVisits = z.infer<typeof onSiteVisitsSchema>;
