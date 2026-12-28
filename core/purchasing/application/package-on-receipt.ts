import { packageWeightErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import {
  findDeclaredPackage,
  type DeclaredPackageRecord,
} from '../infra/package-weight-repository';
import { refuseWith } from './errors';

/** The package must be declared on the receipt's own expected receipt. */
export async function loadDeclaredPackage(
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
  packageId: string,
): Promise<DeclaredPackageRecord> {
  const declaredPackage = await findDeclaredPackage(tx, packageId);
  if (
    declaredPackage === null ||
    receipt.expectedReceiptId === null ||
    declaredPackage.expectedReceiptId !== receipt.expectedReceiptId
  ) {
    refuseWith(packageWeightErrors.packageNotOnReceipt, 'packageId', packageId);
  }
  return declaredPackage;
}
