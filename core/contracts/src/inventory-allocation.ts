import { z } from 'zod';
import {
  code,
  commandEnvelope,
  commandId,
  inventoryCommandLimits,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
} from './inventory-commands';
import { materialRequestStates } from './inventory-material-request';
import { quantitySchema } from './inventory-read';

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const allocationPaths = {
  proposal: '/v1/inventory/allocations/proposal',
  allocate: '/v1/inventory/allocations',
  release: '/v1/inventory/allocations/release',
  requestReservations: '/v1/inventory/material-requests/{materialRequestId}/reservations',
  issue: '/v1/inventory/material-requests/issue',
} as const;

export const allocationLimits = {
  proposalLineIdsMax: 50,
} as const;

/** Why a stock line was left out of a proposal (ADR-0011 §1). */
export const allocationSkipReasons = [
  /** The key sits in a handling unit: issue the whole unit, or unpack it first (ADR-0028 D5). */
  'in_handling_unit',
  'not_available',
  'not_issuable_place',
  /** Past its expiry date on the day the stock is needed (ADR-0038 D6). */
  'expired',
  'no_unreserved_quantity',
  'need_met',
] as const;

/** open: still held. consumed: issued. released: let go. */
export const reservationStates = ['open', 'consumed', 'released'] as const;

export const allocationMessages = {
  requestLineIdsRequired: 'Add at least one request line.',
  requestLineIdsTooMany: `A proposal asks for at most ${allocationLimits.proposalLineIdsMax} request lines.`,
  requestLineIdsRepeated: 'A request line appears twice.',
  reservationIdsRequired: 'Add at least one reservation.',
  reservationIdsRepeated: 'A reservation appears twice.',
  policyVersion: 'The policy version is a whole number from 1.',
} as const;

export const allocationErrors = {
  noAllocationPolicy: {
    code: 'no_allocation_policy',
    message: 'No allocation policy applies to this request.',
  },
  reservationNotOpen: {
    code: 'reservation_not_open',
    message: 'This reservation is no longer open.',
  },
  issueExceedsReservation: {
    code: 'issue_exceeds_reservation',
    message: 'The issue quantity is more than this reservation still holds.',
  },
} as const;

const id = z.uuid();
const instant = z.iso.datetime();
const person = z.object({ id, name: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const locationRef = z.object({ id, code: z.string() });

export const allocationPolicyRefSchema = z.object({
  id: code,
  version: z.number().int().min(1, allocationMessages.policyVersion),
});

const uniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length;

/** `id1,id2` in a query string, or an array. */
function idsFromQuery(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

const requestLineIdsQuery = z.preprocess(
  idsFromQuery,
  z
    .array(id)
    .min(1, allocationMessages.requestLineIdsRequired)
    .max(allocationLimits.proposalLineIdsMax, allocationMessages.requestLineIdsTooMany)
    .refine(uniqueIds, { message: allocationMessages.requestLineIdsRepeated }),
);

export const allocationProposalQuerySchema = z.object({
  requestLineIds: requestLineIdsQuery,
});

const takenCandidateSchema = z.object({
  stockKeyId: id,
  location: locationRef,
  quantity: quantitySchema,
});

const skippedCandidateSchema = z.object({
  stockKeyId: id,
  location: locationRef,
  quantity: quantitySchema,
  reason: z.enum(allocationSkipReasons),
});

const proposalLineSchema = z.object({
  requestLineId: id,
  policy: allocationPolicyRefSchema,
  need: quantitySchema,
  taken: z.array(takenCandidateSchema),
  skipped: z.array(skippedCandidateSchema),
  short: quantitySchema,
});

export const allocationProposalSchema = z.object({
  lines: z.array(proposalLineSchema),
});

const requestLineIdsCommand = z
  .array(id)
  .min(1, allocationMessages.requestLineIdsRequired)
  .max(inventoryCommandLimits.linesMax, inventoryCommandMessages.linesTooMany)
  .refine(uniqueIds, { message: allocationMessages.requestLineIdsRepeated });

export const allocateCommandSchema = z.object({
  ...commandEnvelope,
  requestLineIds: requestLineIdsCommand,
});

const allocatedLineSchema = z.object({
  requestLineId: id,
  policy: allocationPolicyRefSchema,
  taken: z.array(
    z.object({
      reservationId: id,
      stockKeyId: id,
      location: locationRef,
      quantity: quantitySchema,
    }),
  ),
  short: quantitySchema,
});

export const allocateResultSchema = z.object({
  commandId,
  lines: z.array(allocatedLineSchema),
});

const reservationIds = z
  .array(id)
  .min(1, allocationMessages.reservationIdsRequired)
  .max(inventoryCommandLimits.linesMax, inventoryCommandMessages.linesTooMany)
  .refine(uniqueIds, { message: allocationMessages.reservationIdsRepeated });

export const releaseReservationsCommandSchema = z.object({
  commandId,
  reasonCode: code,
  reservationIds,
});

export const releaseReservationsResultSchema = z.object({
  commandId,
  released: z.array(z.object({ reservationId: id, quantity: quantitySchema })),
});

export const reservationRowSchema = z.object({
  reservationId: id,
  requestLineId: id,
  item: namedRef,
  stockKeyId: id,
  location: locationRef,
  /** Still held for the request. */
  reserved: quantitySchema,
  consumed: quantitySchema,
  released: quantitySchema,
  state: z.enum(reservationStates),
  policy: allocationPolicyRefSchema,
  reservedAt: instant,
  reservedBy: person,
});

export const requestReservationsSchema = z.object({
  rows: z.array(reservationRowSchema),
});

const issueLineInput = z.object({
  reservationId: id,
  quantity: positiveQuantity,
});

export const issueAgainstRequestCommandSchema = z
  .object({
    ...commandEnvelope,
    materialRequestId: id,
    lines: linesOf(issueLineInput),
  })
  .refine(
    (command) =>
      new Set(command.lines.map((line) => line.reservationId)).size === command.lines.length,
    {
      message: allocationMessages.reservationIdsRepeated,
      path: ['lines'],
    },
  );

export const issueAgainstRequestResultSchema = z.object({
  commandId,
  movementId: id,
  requestState: z.enum(materialRequestStates),
  lines: z.array(
    z.object({
      reservationId: id,
      lineId: id,
      fromStockKeyId: id,
      toStockKeyId: id,
    }),
  ),
});

export type AllocationPolicyRef = z.infer<typeof allocationPolicyRefSchema>;
export type AllocationProposalQuery = z.infer<typeof allocationProposalQuerySchema>;
export type AllocationProposal = z.infer<typeof allocationProposalSchema>;
export type AllocateCommand = z.infer<typeof allocateCommandSchema>;
export type AllocateResult = z.infer<typeof allocateResultSchema>;
export type ReleaseReservationsCommand = z.infer<typeof releaseReservationsCommandSchema>;
export type ReleaseReservationsResult = z.infer<typeof releaseReservationsResultSchema>;
export type ReservationRow = z.infer<typeof reservationRowSchema>;
export type RequestReservations = z.infer<typeof requestReservationsSchema>;
export type IssueAgainstRequestCommand = z.infer<typeof issueAgainstRequestCommandSchema>;
export type IssueAgainstRequestResult = z.infer<typeof issueAgainstRequestResultSchema>;
