import { z } from 'zod';

export const ownerKinds = ['own', 'vendor_consigned', 'customer_supplied'] as const;

export const ownerKindSchema = z.enum(ownerKinds);

export type OwnerKind = z.infer<typeof ownerKindSchema>;

/** Dimensions that identify one stock key (null means "not used"). */
export interface StockKeyDimensions {
  branchId: string;
  itemId: string;
  variantId: string | null;
  locationId: string;
  lotId: string | null;
  serialId: string | null;
  handlingUnitId: string | null;
  segmentId: string | null;
  status: string;
  statusReason: string | null;
  ownerKind: OwnerKind;
  ownerPartyId: string | null;
}
