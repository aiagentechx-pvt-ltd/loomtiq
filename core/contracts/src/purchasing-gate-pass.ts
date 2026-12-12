import { z } from 'zod';
import {
  commandEnvelope,
  commandId,
  inventoryCommandLimits,
  reference,
} from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { driverName, vehicleRef } from './gate-visit';
import { gateCommandErrors } from './gate-visit-commands';
import { expectedReceiptStatuses, submitterKinds } from './purchasing-read';
import { count, date, id, namedRef } from './purchasing-refs';

export const gatePassPaths = {
  issue: '/v1/purchasing/gate-passes',
  /** GET with `?code=`: the pass a scanned QR names. */
  lookup: '/v1/purchasing/gate-passes/lookup',
  sheet: '/v1/purchasing/expected-receipts/{expectedReceiptId}/gate-pass',
} as const;

export const gatePassMessages = { codeInvalid: 'This is not a gate pass code.' } as const;

const GATE_PASS_CODE = /^gp-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** What the QR holds: "gp-" and a random version-4 UUID, so nobody can work a pass out from its number. A scanner may send capitals or spaces. */
export const gatePassCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(GATE_PASS_CODE, gatePassMessages.codeInvalid);

/** The branch and the issuer (our staff now, a supplier later) come from the signed-in user, never from the body. */
export const issueGatePassSchema = z.object({
  ...commandEnvelope,
  expectedReceiptId: id,
  vehicleRef,
  driverName,
  /** The seal number on the vehicle, when it has one. */
  sealRef: reference.nullable().default(null),
});

export const gatePassResultSchema = z.object({
  commandId,
  gatePassId: id,
  number: z.string(),
  passCode: gatePassCode,
});

export const gatePassSchema = z.object({
  gatePassId: id,
  number: z.string(),
  passCode: gatePassCode,
  vehicleRef: z.string(),
  driverName: z.string(),
  sealRef: z.string().nullable(),
  issuedBy: z.object({ kind: z.enum(submitterKinds), id, name: z.string() }),
  /** A UTC instant set by the server. */
  issuedAt: z.iso.datetime(),
});

export const gatePassLineSchema = z.object({
  purchaseOrder: z.object({ id, number: z.string().nullable() }),
  lineNumber: z.number().int().min(1),
  item: namedRef,
  lotCode: z.string().nullable(),
  packageCount: count,
  quantity: quantitySchema,
});

/** What the printed pass shows, and the pass itself once issued (null before). */
export const gatePassSheetSchema = z.object({
  expectedReceipt: z.object({
    id,
    number: z.string().nullable(),
    status: z.enum(expectedReceiptStatuses),
    supplier: namedRef,
    supplierDocumentRef: z.string().nullable(),
    expectedArrivalDate: date,
    vehicleRef: z.string().nullable(),
  }),
  lines: z.array(gatePassLineSchema).max(inventoryCommandLimits.linesMax),
  packageCount: count,
  gatePass: gatePassSchema.nullable(),
});

export const gatePassLookupQuerySchema = z.object({ code: gatePassCode });

export const gatePassErrors = {
  gatePassAlreadyIssued: {
    code: 'gate_pass_already_issued',
    message: 'This expected receipt already has a gate pass. Print it again instead.',
  },
  expectedReceiptNotSubmitted: gateCommandErrors.expectedReceiptNotSubmitted,
} as const;

export type IssueGatePassInput = z.infer<typeof issueGatePassSchema>;
export type GatePassResult = z.infer<typeof gatePassResultSchema>;
export type GatePass = z.infer<typeof gatePassSchema>;
export type GatePassSheet = z.infer<typeof gatePassSheetSchema>;
