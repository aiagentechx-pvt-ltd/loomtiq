import { z } from 'zod';
import { identityCheckSchema, temporaryPasswordIssueSchema, userDisplayName } from './access';
import { commandId } from './inventory-commands';
import { packingListImportSchema } from './purchasing-import';
import { unitPriceSchema } from './money';
import { expectedReceiptStatuses, purchaseOrderLineSchema } from './purchasing-read';
import { count, date, id, namedRef } from './purchasing-refs';

export { userKinds, type UserKind } from './user-kinds';

export const supplierPortalLimits = {
  branchesPerSupplierUserMax: 20,
  ordersShownMax: 100,
  shipmentsShownMax: 100,
} as const;

export const supplierUserPaths = { invite: '/v1/access/supplier-users' } as const;

/** Every portal route takes the supplier from the signed-in user. */
export const supplierPortalPaths = {
  home: '/v1/purchasing/supplier-portal/home',
  packingListTemplate: '/v1/purchasing/supplier-portal/packing-lists/template',
  packingListPreview: '/v1/purchasing/supplier-portal/packing-lists/preview',
  packingListCommit: '/v1/purchasing/supplier-portal/packing-lists',
  gatePassSheet: '/v1/purchasing/supplier-portal/expected-receipts/{expectedReceiptId}/gate-pass',
  gatePassIssue: '/v1/purchasing/supplier-portal/gate-passes',
  order: '/v1/purchasing/supplier-portal/purchase-orders/{purchaseOrderId}',
} as const;

/** The characters IAM allows. The server also checks that it starts with the supplier's code and a dot. */
const supplierLoginId = z
  .string()
  .trim()
  .min(3, 'A supplier login is at least 3 characters.')
  .max(64, 'A supplier login is at most 64 characters.')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    'A supplier login uses letters, digits, dots, hyphens and underscores.',
  );

export const inviteSupplierUserSchema = z
  .object({
    commandId,
    /** The supplier: a master-data party with the supplier role. */
    partyId: id,
    /** `<supplier code>.<name>`, such as `SUP-0001.asha`. */
    loginId: supplierLoginId,
    displayName: userDisplayName,
    /** A role that holds only keys a supplier may hold. */
    roleId: id,
    /** The branches the supplier delivers to; each must be in the inviter's scope. */
    branchIds: z
      .array(id)
      .min(1, 'Choose at least one branch.')
      .max(supplierPortalLimits.branchesPerSupplierUserMax),
    defaultBranchId: id,
    identityCheck: identityCheckSchema,
  })
  .refine((input) => new Set(input.branchIds).size === input.branchIds.length, {
    path: ['branchIds'],
    message: 'Choose each branch once.',
  })
  .refine((input) => input.branchIds.includes(input.defaultBranchId), {
    path: ['defaultBranchId'],
    message: 'The default branch must be one of the chosen branches.',
  });

/** `issued` is null on a repeat of the same command: the password is shown once and never stored. Reset it for a new one. */
export const inviteSupplierUserResultSchema = z.object({
  commandId,
  userId: id,
  loginId: z.string(),
  issued: temporaryPasswordIssueSchema.nullable(),
});

export const supplierUserErrors = {
  partyNotActiveSupplier: {
    code: 'party_not_active_supplier',
    message: 'This party is not an active supplier.',
  },
  loginIdNeedsSupplierCode: {
    code: 'login_id_needs_supplier_code',
    message: 'A supplier login starts with the supplier code and a dot, such as SUP-0001.asha.',
  },
  loginIdIsEmployeeCode: {
    code: 'login_id_is_employee_code',
    message: 'This login is an employee code. Choose another.',
  },
  supplierRoleTooWide: {
    code: 'supplier_role_too_wide',
    message: 'A supplier user’s role may hold only supplier portal rights.',
  },
} as const;

/** The packing-list fields without the supplier, which comes from the signed-in user (ADR-0025 §6). */
export const supplierPackingListImportSchema = packingListImportSchema.omit({ supplierId: true });
export const supplierCommitPackingListSchema = supplierPackingListImportSchema.extend({
  commandId,
});

export const supplierPortalOrderSchema = z.object({
  purchaseOrder: z.object({ id, number: z.string() }),
  branchId: id,
  orderDate: date,
  lineCount: count,
  /** Lines where the quantity ordered is more than the confirmed goods receipts have accepted. */
  openLineCount: count,
  /** The earliest expected date of an open line; null when none has one. */
  nextExpectedDate: date.nullable(),
});

/**
 * A line as the supplier sees it. The price of the supplier's own line reaches the portal
 * (ADR-0031, amendment of 26 Dec 2026). A note the buyer wrote for its staff still does not.
 * A missing price reads as null, so an older server still parses.
 */
export const supplierPortalOrderLineSchema = purchaseOrderLineSchema
  .pick({
    lineId: true,
    lineNumber: true,
    item: true,
    variant: true,
    orderedQuantity: true,
    receivedQuantity: true,
    openQuantity: true,
    expectedDate: true,
    status: true,
    unitPrice: true,
  })
  .extend({
    unitPrice: unitPriceSchema.nullable().default(null),
  });

/** One confirmed order of the signed-in supplier. */
export const supplierPortalOrderDetailSchema = z.object({
  purchaseOrder: z.object({ id, number: z.string() }),
  branchId: id,
  orderDate: date,
  lines: z.array(supplierPortalOrderLineSchema),
});

export const supplierPortalShipmentSchema = z.object({
  expectedReceipt: z.object({
    id,
    /** Null while a draft. */
    number: z.string().nullable(),
    status: z.enum(expectedReceiptStatuses),
  }),
  branchId: id,
  supplierDocumentRef: z.string().nullable(),
  expectedArrivalDate: date,
  purchaseOrderNumbers: z.array(z.string()),
  packageCount: count,
  vehicleRef: z.string().nullable(),
  gatePass: z.object({ gatePassId: id, number: z.string(), issuedAt: z.iso.datetime() }).nullable(),
});

export const supplierPortalHomeSchema = z.object({
  supplier: namedRef,
  orders: z.array(supplierPortalOrderSchema).max(supplierPortalLimits.ordersShownMax),
  shipments: z.array(supplierPortalShipmentSchema).max(supplierPortalLimits.shipmentsShownMax),
});

export const supplierPortalErrors = {
  notASupplierUser: {
    code: 'not_a_supplier_user',
    message: 'Only a supplier user can use the supplier portal.',
  },
  supplierNotYours: {
    code: 'supplier_not_yours',
    message: 'A supplier user acts only for its own supplier.',
  },
  rateLimited: {
    code: 'rate_limited',
    message: 'Too many requests. Wait a minute and try again.',
  },
} as const;

export type InviteSupplierUserInput = z.infer<typeof inviteSupplierUserSchema>;
export type InviteSupplierUserResult = z.infer<typeof inviteSupplierUserResultSchema>;
export type SupplierPackingListImport = z.infer<typeof supplierPackingListImportSchema>;
export type SupplierCommitPackingList = z.infer<typeof supplierCommitPackingListSchema>;
export type SupplierPortalHome = z.infer<typeof supplierPortalHomeSchema>;
export type SupplierPortalOrderDetail = z.infer<typeof supplierPortalOrderDetailSchema>;
export type SupplierPortalOrderLine = z.infer<typeof supplierPortalOrderLineSchema>;
