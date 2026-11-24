import { z } from 'zod';
import {
  employeeFieldSchemas,
  employeeStatuses,
  ownEmploymentSource,
} from '@loomtiq/contracts';

const eventEnvelope = {
  /** Names the HRMS. Never the built-in source: that source writes through the screens. */
  source: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z][a-z0-9-]*$/)
    .refine(
      (value) => value !== ownEmploymentSource,
      'The built-in source does not send events.',
    ),
  /** The sender's own event id. A repeat of it is ignored. */
  eventId: z.string().min(1).max(200),
  /** The employee in the sender's system. */
  externalRef: z.string().min(1).max(200),
};

const fields = employeeFieldSchemas;

/**
 * An event is held to the rules of the screens: the same field schemas, so a bad
 * date, a blank name or a malformed code is refused the same way.
 */
export const externalEmploymentEventSchema = z.discriminatedUnion('kind', [
  z.object({
    ...eventEnvelope,
    kind: z.literal('joined'),
    code: fields.code,
    fullName: fields.fullName,
    designation: fields.designation,
    dateOfJoining: fields.plainDate,
    workEmail: fields.workEmail.default(null),
    mobile: fields.mobile.default(null),
    companyCode: z.string().min(1).max(40),
    branchCode: z.string().min(1).max(40),
  }),
  z.object({
    ...eventEnvelope,
    kind: z.literal('profile_updated'),
    fullName: fields.fullName.optional(),
    designation: fields.designation.optional(),
    workEmail: fields.workEmail.optional(),
    mobile: fields.mobile.optional(),
  }),
  z.object({
    ...eventEnvelope,
    kind: z.literal('status_changed'),
    status: z.enum(employeeStatuses),
    reason: fields.reason,
    effectiveOn: fields.plainDate,
  }),
]);

export type ExternalEmploymentEvent = z.infer<typeof externalEmploymentEventSchema>;

export interface EmploymentEventBatch {
  readonly events: readonly unknown[];
  /** Pass back to `pull` to continue. `null` when the source has nothing more. */
  readonly next: string | null;
}

/**
 * Where employment events come from when they do not come from the screens: the
 * customer's HRMS, or a later full loomtiq HRMS. An adapter turns that
 * system's feed into events. It does not write, and it does not have to
 * validate: `applyExternalEmploymentEvent` is the only way an event changes data
 * and it validates every one.
 *
 * No HTTP route accepts events yet. Its authentication design comes later.
 */
export interface EmploymentSource {
  readonly name: string;
  pull(cursor: string | null): Promise<EmploymentEventBatch>;
}
