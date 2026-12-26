import { useState } from 'react';
import type { z } from 'zod';
import {
  goodsReceiptDetailSchema,
  packageIssuePaths,
  packageIssueReasonsSchema,
  packageTypesSchema,
  packageWeightPaths,
  purchasingReadPaths,
  receivedPackagesSchema,
  type GoodsReceiptDetail,
  type PackageIssueReasons,
  type ReceivedPackages,
} from '@loomtiq/contracts';
import { useRead, type ReadResult } from '../lookup/use-read';
import type { DeliveryRead } from './receive-notices';

type PackageTypes = z.infer<typeof packageTypesSchema>;
export type PackageTypeRow = PackageTypes['rows'][number];

/** The pack's package types: still being read, not readable, or read. */
export type PackageTypesLoad =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rows: readonly PackageTypeRow[] };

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
      /** The pack's package types, with what each may hold. The screen draws without them. */
      packageTypes: PackageTypesLoad;
      /** The pack's reasons for flagging a package. The screen draws without them. */
      issueReasons: ReadResult<PackageIssueReasons>;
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

/**
 * A list of the pack, read again with `round`. Once read it stays on show until a newer answer
 * arrives, so reading it again after a scan never turns off what needs it.
 */
function usePackList<T>(path: string, round: number, schema: z.ZodType<T>): ReadResult<T> {
  const result = useRead(path, round, schema);
  const [shown, setShown] = useState<{ value: T }>();
  if (result.kind === 'ready' && result.value !== shown?.value) setShown({ value: result.value });
  if (result.kind === 'ready' || shown === undefined) return result;
  return { kind: 'ready', value: shown.value };
}

/** The pack's package types. */
function usePackageTypes(round: number): PackageTypesLoad {
  const types = usePackList(purchasingReadPaths.packageTypes, round, packageTypesSchema);
  return types.kind === 'ready' ? { kind: 'ready', rows: types.value.rows } : { kind: types.kind };
}

type PackagesLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'ready'; value: ReceivedPackages };

/**
 * The declared packages, read again with `round`. Once read they stay on show until a newer answer
 * arrives, so a supervisor turning tracking on shows at the next read without the screen blinking.
 */
function useDeclaredPackages(goodsReceiptId: string, round: number): PackagesLoad {
  const result = useRead(
    packageWeightPaths.packages.replace(RECEIPT_ID, goodsReceiptId),
    round,
    receivedPackagesSchema,
  );
  const [shown, setShown] = useState<ReceivedPackages>();
  if (result.kind === 'ready' && result.value !== shown) setShown(result.value);
  if (result.kind === 'ready') return result;
  if (shown?.goodsReceiptId === goodsReceiptId) return { kind: 'ready', value: shown };
  return result;
}

/**
 * One delivery's four reads, all read again with `round`: after a failure, a pause or resume, or a
 * send the server answered.
 */
export function useDelivery(goodsReceiptId: string, round: number): DeliveryLoad {
  const receipt = useReceipt(goodsReceiptId, round);
  const packages = useDeclaredPackages(goodsReceiptId, round);
  const packageTypes = usePackageTypes(round);
  const issueReasons = usePackList(packageIssuePaths.reasons, round, packageIssueReasonsSchema);
  if (receipt.kind === 'failed') return { kind: 'failed', error: receipt.error, read: 'receipt' };
  if (packages.kind === 'failed')
    return { kind: 'failed', error: packages.error, read: 'packages' };
  if (receipt.kind === 'shown' && packages.kind === 'ready') {
    return {
      kind: 'ready',
      receipt: receipt.value,
      freshness: receipt.freshness,
      packages: packages.value,
      typeLabels: new Map(
        (packageTypes.kind === 'ready' ? packageTypes.rows : []).map((type) => [
          type.typeKey,
          type.label,
        ]),
      ),
      packageTypes,
      issueReasons,
    };
  }
  return { kind: 'loading' };
}
