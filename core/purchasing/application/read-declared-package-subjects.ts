import type { AppDatabase } from '@loomtiq/db';
import { findDeclaredPackageSubjects } from '../infra/declared-package-repository';
import type { PurchasingPorts } from './ports';
import { named, quantityOf } from './read-support';

/** What a label of a declared package shows, and the branch the package belongs to. */
export interface DeclaredPackageSubject {
  readonly id: string;
  readonly branchId: string;
  readonly packageCode: string;
  /** The package's handling-unit type, which a label layout can be chosen by. */
  readonly typeKey: string;
  readonly label: string;
  readonly lotCode: string | null;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly itemName: string;
}

/**
 * Declared packages by id, read in the caller's transaction with one query and one item lookup,
 * whatever their expected receipt. An id that is unknown or outside the caller's scope is absent.
 */
export async function readDeclaredPackageSubjects(
  tx: AppDatabase,
  packageIds: readonly string[],
  ports: Pick<PurchasingPorts, 'lookupItems'>,
): Promise<readonly DeclaredPackageSubject[]> {
  const packages = await findDeclaredPackageSubjects(tx, packageIds);
  const items = await ports.lookupItems(tx, [...new Set(packages.map((stored) => stored.itemId))]);
  return packages.map((stored) => ({
    id: stored.id,
    branchId: stored.branchId,
    packageCode: stored.packageCode,
    typeKey: stored.typeKey,
    label: stored.label,
    lotCode: stored.lotCode,
    quantity: quantityOf(stored.quantityValue, stored.quantityUnit),
    itemName: named(items, stored.itemId).name,
  }));
}
