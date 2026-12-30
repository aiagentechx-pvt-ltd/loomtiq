import { z } from 'zod';
import { inventoryReadLimits, pageSize } from './inventory-read';
import { id } from './purchasing-refs';
import { queryText } from './query-text';

export const gatePassRegisterPaths = { register: '/v1/gate/pass-register' } as const;

export const gatePassRegisterMessages = {
  pageTokenInvalid: 'The page token is not valid.',
  /** The instants of a vehicle follow from the state of its pass. */
  instantsOfState:
    'Only a vehicle on site or gone has a gate-in, and only one that left a gate-out.',
} as const;

export const gatePassDirections = ['inbound', 'outbound'] as const;

/**
 * issued: the vehicle has not come through the gate. on_site: it came in and has not left (inbound
 * only). left: it went out. cancelled: the pass no longer lets a vehicle through.
 */
export const gatePassStates = ['issued', 'on_site', 'left', 'cancelled'] as const;

const instant = z.iso.datetime();

/** One gate pass of the branch, issued by purchasing (inbound) or shipping (outbound). */
export const gatePassRegisterRowSchema = z
  .object({
    /** Unique in the register: two directions never share one. */
    gatePassId: id,
    number: z.string(),
    direction: z.enum(gatePassDirections),
    state: z.enum(gatePassStates),
    /** As it stands on the pass. The vehicle that came in can carry another number. */
    vehicleRef: z.string(),
    driverName: z.string(),
    sealRef: z.string().nullable(),
    /** The supplier of an inbound pass, the customer of an outbound one. */
    partyName: z.string(),
    /** The expected receipt of an inbound pass, the dispatch of an outbound one. */
    document: z.object({ id, number: z.string().nullable() }),
    /** The number on the paper that travels: the supplier's document, or our delivery note. */
    paperRef: z.string().nullable(),
    /** UTC instants set by the server (rule 4). */
    issuedAt: instant,
    /** The newest gate-in with this pass. Always null for an outbound pass: its vehicle has no visit. */
    gateInAt: instant.nullable(),
    gateOutAt: instant.nullable(),
  })
  .refine(
    ({ direction, state, gateInAt, gateOutAt }) => {
      const cameIn = state === 'on_site' || (state === 'left' && direction === 'inbound');
      return (gateInAt !== null) === cameIn && (gateOutAt !== null) === (state === 'left');
    },
    { message: gatePassRegisterMessages.instantsOfState, path: ['state'] },
  );

export const gatePassRegisterQuerySchema = z.object({
  direction: z.enum(gatePassDirections).optional(),
  state: z.enum(gatePassStates).optional(),
  /** Any part of the pass number, the vehicle, the document's number or the paper's number. */
  search: queryText('search').trim().min(1).max(inventoryReadLimits.searchLengthMax).optional(),
  pageSize,
  pageToken: z.base64url(gatePassRegisterMessages.pageTokenInvalid).min(1).optional(),
});

/**
 * Newest issued first. With a `state` asked, a page can hold fewer rows than its size, or none, and
 * still have a next page: read on until `nextPageToken` is null.
 */
export const gatePassRegisterSchema = z.object({
  rows: z.array(gatePassRegisterRowSchema),
  nextPageToken: z.string().nullable(),
});

export type GatePassDirection = (typeof gatePassDirections)[number];
export type GatePassState = (typeof gatePassStates)[number];
export type GatePassRegisterRow = z.infer<typeof gatePassRegisterRowSchema>;
export type GatePassRegisterQuery = z.input<typeof gatePassRegisterQuerySchema>;
export type GatePassRegister = z.infer<typeof gatePassRegisterSchema>;
