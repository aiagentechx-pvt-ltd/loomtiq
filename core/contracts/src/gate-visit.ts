import { z } from 'zod';
import { pageSize, pageToken } from './inventory-read';
import { id, person } from './purchasing-refs';

export const gateLimits = {
  vehicleRefLength: 30,
  driverNameLength: 80,
  expectedReceiptsPerVisitMax: 10,
} as const;

export const gateMessages = {
  receiptRepeated: 'Each expected receipt can be named once per visit.',
};

export const gateReadPaths = {
  onSite: '/v1/gate/visits/on-site',
  visit: '/v1/gate/visits/{gateVisitId}',
} as const;

const shortText = (max: number) => z.string().trim().min(1).max(max);
export const vehicleRef = shortText(gateLimits.vehicleRefLength);
export const driverName = shortText(gateLimits.driverNameLength);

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
});

export const onSiteVisitsQuerySchema = z.object({ pageSize, pageToken: pageToken.optional() });
export type OnSiteVisitsQuery = z.input<typeof onSiteVisitsQuerySchema>;
export const onSiteVisitsSchema = z.object({
  rows: z.array(gateVisitSchema),
  nextPageToken: z.string().nullable(),
});

export type GateVisit = z.infer<typeof gateVisitSchema>;
export type OnSiteVisits = z.infer<typeof onSiteVisitsSchema>;
