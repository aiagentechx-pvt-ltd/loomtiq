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

/**
 * Stable identity text for a stock key. Equal text means the same key.
 * Compare with `<` / `>` (code unit), never `localeCompare`.
 */
export function stockKeyIdentityText(dimensions: StockKeyDimensions): string {
  return JSON.stringify([
    dimensions.branchId,
    dimensions.itemId,
    dimensions.variantId,
    dimensions.locationId,
    dimensions.lotId,
    dimensions.serialId,
    dimensions.handlingUnitId,
    dimensions.segmentId,
    dimensions.status,
    dimensions.statusReason,
    dimensions.ownerKind,
    dimensions.ownerPartyId,
  ]);
}
