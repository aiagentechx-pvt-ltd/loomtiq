import { useState } from 'react';
import type { z } from 'zod';
import {
  goodsReceiptDetailSchema,
  packageTypesSchema,
  packageWeightPaths,
  purchasingReadPaths,
  receivedPackagesSchema,
  type GoodsReceiptDetail,
  type ReceivedPackages,
} from '@loomtiq/contracts';
import { useRead, type ReadResult } from '../lookup/use-read';
import type { DeliveryRead } from './receive-notices';

type PackageTypes = z.infer<typeof packageTypesSchema>;

const RECEIPT_ID = '{goodsReceiptId}';

/** Whether the receipt on the screen is the latest answer, is being read again, or could not be read again. */
export type ReceiptFreshness =
  { kind: 'fresh' } | { kind: 'reading' } | { kind: 'old'; error: unknown };

/**
 * What the screen needs before it can draw: the receipt, its declared packages and the pack's type
 * names. The type names are never needed to draw: without them a type shows by its key.
 */
export type DeliveryLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; error: unknown; read: DeliveryRead }
  | {
      kind: 'ready';
      receipt: GoodsReceiptDetail;
      freshness: ReceiptFreshness;
      packages: ReceivedPackages;
      typeLabels: ReadonlyMap<string, string>;
    };

type Receipt =
  | { kind: 'loading' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'shown'; value: GoodsReceiptDetail; freshness: ReceiptFreshness };

/**
 * The receipt, read again after a pause or resume (`receiptRound`) without hiding the screen: once a
 * receipt was shown it stays, reading or old, until a newer answer arrives. Anything else about a
 * newer round is as in `useRead`.
 */
function useReceipt(goodsReceiptId: string, receiptRound: number): Receipt {
  const result: ReadResult<GoodsReceiptDetail> = useRead(
    purchasingReadPaths.goodsReceipt.replace(RECEIPT_ID, goodsReceiptId),
    receiptRound,
    goodsReceiptDetailSchema,
  );
  const [shown, setShown] = useState<GoodsReceiptDetail>();
  if (result.kind === 'ready') {
    if (result.value !== shown) setShown(result.value);
    return { kind: 'shown', value: result.value, freshness: { kind: 'fresh' } };
  }
  if (shown === undefined) return result;
  const freshness: ReceiptFreshness =
    result.kind === 'failed' ? { kind: 'old', error: result.error } : { kind: 'reading' };
  return { kind: 'shown', value: shown, freshness };
}

/** The pack's names for the package types; until they are read, or when that fails, a type shows by its key. */
function typeLabelsOf(types: ReadResult<PackageTypes>): ReadonlyMap<string, string> {
  const rows = types.kind === 'ready' ? types.value.rows : [];
  return new Map(rows.map((type) => [type.typeKey, type.label]));
}

/**
 * One delivery's three reads. `round` reads them all again (after a failure); `receiptRound` is the
 * receipt's own round and always includes `round`.
 */
export function useDelivery(
  goodsReceiptId: string,
  round: number,
  receiptRound: number,
): DeliveryLoad {
  const receipt = useReceipt(goodsReceiptId, receiptRound);
  const packages = useRead(
    packageWeightPaths.packages.replace(RECEIPT_ID, goodsReceiptId),
    round,
    receivedPackagesSchema,
  );
  const typeLabels = typeLabelsOf(
    useRead(purchasingReadPaths.packageTypes, round, packageTypesSchema),
  );
  if (receipt.kind === 'failed') return { kind: 'failed', error: receipt.error, read: 'receipt' };
  if (packages.kind === 'failed')
    return { kind: 'failed', error: packages.error, read: 'packages' };
  if (receipt.kind === 'shown' && packages.kind === 'ready') {
    return {
      kind: 'ready',
      receipt: receipt.value,
      freshness: receipt.freshness,
      packages: packages.value,
      typeLabels,
    };
  }
  return { kind: 'loading' };
}
